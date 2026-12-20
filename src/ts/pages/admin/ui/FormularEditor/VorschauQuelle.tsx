import { DBStack } from '@db-ux/react-core-components';
import { Role } from '@otto-kirchheim/nebengeld-shared';
import type { Daten } from '@otto-kirchheim/nebengeld-shared';
import { useEffect, useRef, useState } from 'react';
import { getUserCookie } from '@/shared/api/token/decodeAccessToken';
import dayjs from '@/shared/lib/date/configDayjs';
import Storage from '@/shared/lib/storage/Storage';
import { DbAuswahl } from '@/shared/ui/form/DbFeld';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import { ladeBenutzerPdfDaten, ladeVorschauBenutzer, type VorschauBenutzer } from '../../api/vorschauDaten';

/** Daten eines Benutzers für die Vorschau (statt der Beispieldaten). */
export interface BenutzerVorschau {
  daten: Daten;
  /** Benutzername, für Beschriftungen. */
  name: string;
}

type Props = {
  /** Formular-Code (`meta.pdf.formular`), bestimmt welche Ressourcen geladen werden. */
  formular: string;
  /** Meldet die geladenen Daten, `null` = Beispieldaten (Rückfall). */
  onChange: (vorschau: BenutzerVorschau | null) => void;
};

/**
 * Ob der angemeldete Benutzer fremde Daten lesen darf: die Admin-API (`admin/<ressource>?userId=`) ist Super-Admin-only.
 *
 * @returns `true` für Super-Admins.
 */
function istSuperAdmin(): boolean {
  return getUserCookie()?.role === Role.SUPER_ADMIN;
}

/**
 * Jahre zur Auswahl: die letzten fünf plus das nächste, das gewählte immer dabei.
 *
 * @param gewaehlt - Aktuell gewähltes Jahr.
 * @returns Aufsteigende Jahresliste.
 */
function jahrOptionen(gewaehlt: number): number[] {
  const aktuell = dayjs().year();
  const jahre = new Set([gewaehlt, ...Array.from({ length: 7 }, (_, i) => aktuell - 5 + i)]);
  return [...jahre].sort((a, b) => a - b);
}

/**
 * Datenquelle der Editor-Vorschau: Beispieldaten (Standard) oder die Daten eines Benutzers in einem Monat. Nur für
 * Super-Admins sichtbar. Schlägt das Laden fehl, fällt die Vorschau mit Hinweis auf die Beispieldaten zurück.
 *
 * @param props - `formular` bestimmt die Ressourcen, `onChange` erhält die geladenen Daten (`null` = Beispieldaten).
 */
export function VorschauQuelle({ formular, onChange }: Props) {
  const erlaubt = istSuperAdmin();
  const [benutzer, setBenutzer] = useState<VorschauBenutzer[]>([]);
  const [userId, setUserId] = useState('');
  const [monat, setMonat] = useState(() => Storage.get<number>('Monat') ?? dayjs().month() + 1);
  const [jahr, setJahr] = useState(() => Storage.get<number>('Jahr') ?? dayjs().year());
  const [laedt, setLaedt] = useState(false);
  const [hinweis, setHinweis] = useState('');
  const laufRef = useRef(0);
  const userIdRef = useRef('');
  const monatRef = useRef(monat);
  const jahrRef = useRef(jahr);

  // Benutzerliste einmal laden; ohne Berechtigung gar nicht erst anfragen.
  useEffect(() => {
    if (!erlaubt) return;
    let abbruch = false;
    ladeVorschauBenutzer().then(
      liste => !abbruch && setBenutzer(liste),
      () => !abbruch && setHinweis('Benutzerliste nicht ladbar'),
    );
    return () => {
      abbruch = true;
    };
  }, [erlaubt]);

  /**
   * Lädt die Daten des Benutzers und meldet sie; bei `null`/leerem Benutzer oder Fehler fallen die Beispieldaten zurück.
   * Ein späterer Aufruf macht frühere, noch laufende wirkungslos.
   *
   * @param id - Benutzer-Id, leer = Beispieldaten.
   * @param m - Monat (1-12).
   * @param j - Jahr.
   */
  async function lade(id: string, m: number, j: number): Promise<void> {
    const lauf = ++laufRef.current;
    if (!id) {
      setLaedt(false);
      setHinweis('');
      onChange(null);
      return;
    }
    setLaedt(true);
    try {
      const ergebnis = await ladeBenutzerPdfDaten(id, formular, m, j);
      if (lauf !== laufRef.current) return;
      setHinweis(
        ergebnis.zeilen === 0
          ? `Keine Einträge im ${String(m).padStart(2, '0')}/${j} – Tabellen bleiben leer`
          : `${ergebnis.zeilen} Einträge`,
      );
      onChange({ daten: ergebnis.daten, name: benutzer.find(b => b._id === id)?.userName ?? id });
    } catch (error: unknown) {
      if (lauf !== laufRef.current) return;
      console.error('Vorschau: Benutzerdaten nicht ladbar', error);
      createSnackBar({
        message: 'Die Daten des Benutzers konnten nicht geladen werden – die Beispieldaten bleiben.',
        status: 'error',
        timeout: 4000,
        fixed: true,
      });
      setUserId('');
      setHinweis('');
      onChange(null);
    } finally {
      if (lauf === laufRef.current) setLaedt(false);
    }
  }

  /**
   * Übernimmt eine neue Auswahl und lädt die Daten dazu.
   *
   * @param id - Benutzer-Id, leer = Beispieldaten.
   * @param m - Monat (1-12).
   * @param j - Jahr.
   */
  function waehle(id: string, m: number, j: number): void {
    setUserId(id);
    setMonat(m);
    setJahr(j);
    userIdRef.current = id;
    monatRef.current = m;
    jahrRef.current = j;
    void lade(id, m, j);
  }

  // Beim Ausblenden laufende Ladevorgänge verwerfen (sonst Snackbar und `onChange` nach dem Unmount).
  useEffect(
    () => () => {
      laufRef.current++;
    },
    [],
  );

  // Anderes Formular = andere Ressourcen: gewählten Benutzer neu laden. Benutzer, Monat und Jahr laden über ihre Handler.
  useEffect(() => {
    if (!erlaubt || !userIdRef.current) return;
    // Bis die neuen Daten da sind, nicht die Daten des alten Formulars in der Vorschau stehen lassen.
    onChange(null);
    void lade(userIdRef.current, monatRef.current, jahrRef.current);
    // Nur bei Formularwechsel; `lade` liest die aktuellen Werte über die Refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formular]);

  if (!erlaubt) return null;

  return (
    <DBStack direction="row" wrap gap="small" alignment="center" className="luft-unten-xs zelle-klein">
      <DbAuswahl
        beschriftung="Vorschau-Daten"
        beschriftungZeigen
        id="vorschau-benutzer"
        dicht
        value={userId}
        disabled={laedt}
        title="Beispieldaten oder die echten Daten eines Benutzers (nur Super-Admin) – nur lesend, nichts wird gespeichert"
        onChange={e => waehle(e.target.value, monat, jahr)}
      >
        <option value="">Beispieldaten</option>
        {benutzer.map(b => (
          <option key={b._id} value={b._id}>
            {b.userName}
          </option>
        ))}
      </DbAuswahl>
      {userId && (
        <>
          <DbAuswahl
            beschriftung="Monat"
            beschriftungZeigen
            id="vorschau-monat"
            dicht
            value={String(monat)}
            disabled={laedt}
            onChange={e => waehle(userId, Number(e.target.value), jahr)}
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                {String(i + 1).padStart(2, '0')}
              </option>
            ))}
          </DbAuswahl>
          <DbAuswahl
            beschriftung="Jahr"
            beschriftungZeigen
            id="vorschau-jahr"
            dicht
            value={String(jahr)}
            disabled={laedt}
            onChange={e => waehle(userId, monat, Number(e.target.value))}
          >
            {jahrOptionen(jahr).map(j => (
              <option key={j} value={j}>
                {j}
              </option>
            ))}
          </DbAuswahl>
        </>
      )}
      <span className="farbe-gedaempft" role="status" aria-live="polite">
        {laedt ? 'Lädt…' : hinweis}
      </span>
    </DBStack>
  );
}
