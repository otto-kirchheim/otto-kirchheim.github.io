import { type JSX, useEffect, useRef, useState } from 'react';

import { DBButton, DBStack, DBTag } from '@db-ux/react-core-components';
import { flushExtern } from '@/shared/lib/react-root/reactRoot';
import { DAY_LABELS, gleicheZeiten, isOvernightSchicht } from '@/shared/lib/schicht/resolveSchichtDay';
import { Gruppe } from '@/shared/ui/gruppe/Gruppe';
import type { SchichtBase } from '@/types';
import { ZeitFelder } from './ZeitFelder';

/**
 * Formular für eine neue Zeitvariante. Sind Tage gewählt und weichen die Zeiten vom Standard ab, wird sie beim Klick
 * außerhalb (also auch auf "Speichern"), mit Enter und mit "Fertig" übernommen. "Verwerfen" schließt ohne Übernahme.
 *
 * Bewusst `click` statt `blur`: `blur` käme schon beim Drücken der Maustaste, das Formular klappte zu und der Klick
 * ginge auf dem verschobenen Ziel verloren.
 *
 * @param props - `regelarbeitstage` (wählbare Tage), `defaultConfig`, `onSpeichern` und `onSchliessen`.
 */
export function NeueZeitvariante({
  regelarbeitstage,
  defaultConfig,
  onSpeichern,
  onSchliessen,
}: {
  regelarbeitstage: number[];
  defaultConfig: SchichtBase;
  onSpeichern: (days: number[], config: SchichtBase) => void;
  onSchliessen: () => void;
}): JSX.Element {
  const [days, setDays] = useState<number[]>([]);
  // Nur die eigenen Eingaben: unveränderte Felder folgen einem inzwischen geänderten Standard.
  const [eingabe, setEingabe] = useState<Partial<SchichtBase>>({});
  const huelle = useRef<HTMLDivElement>(null);

  const config = { ...defaultConfig, ...eingabe };
  const gewaehlt = days.filter(day => regelarbeitstage.includes(day));
  const vollstaendig = gewaehlt.length > 0 && config.beginn !== '' && config.ende !== '';

  /** Übernimmt die Variante und schließt das Formular, sofern Tage und Zeiten vollständig sind. */
  const uebernehmen = (): void => {
    if (!vollstaendig) return;
    onSpeichern(gewaehlt, config);
    onSchliessen();
  };

  // Der Listener bleibt einmal angemeldet und liest den neuesten Stand aus der Ref: Übernimmt ein zweites offenes Formular
  // beim selben Klick, rendert das Panel neu; ein dabei neu angemeldeter Listener käme nicht mehr an die Reihe.
  const beiKlickAussen = useRef(() => {});
  useEffect(() => {
    beiKlickAussen.current = () => {
      if (!gleicheZeiten(config, defaultConfig)) flushExtern(uebernehmen);
    };
  });

  useEffect(() => {
    /**
     * Übernimmt bei einem Klick außerhalb, bevor das Ziel reagiert (z. B. "Speichern").
     *
     * @param event - Klick irgendwo im Dokument.
     */
    const beiKlick = (event: MouseEvent): void => {
      if (event.target instanceof Node && !huelle.current?.contains(event.target)) beiKlickAussen.current();
    };
    document.addEventListener('click', beiKlick, true);
    return () => document.removeEventListener('click', beiKlick, true);
  }, []);

  return (
    <div
      ref={huelle}
      onKeyDown={e => {
        // Sonst schickt Enter im Feld das umgebende Formular ab.
        if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        uebernehmen();
      }}
    >
      <Gruppe titel="Neue Zeitvariante">
        <DBStack gap="x-small">
          <DBStack direction="row" wrap justifyContent="center" gap="2x-small">
            {regelarbeitstage.map(day => (
              <DBButton
                key={day}
                type="button"
                variant={days.includes(day) ? 'brand' : 'outlined'}
                size="small"
                style={{ minWidth: '2.5rem' }}
                onClick={() => setDays(prev => (prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]))}
              >
                {DAY_LABELS[day]}
              </DBButton>
            ))}
          </DBStack>
          {isOvernightSchicht(config) && (
            <DBStack direction="row" justifyContent="center">
              <DBTag semantic="neutral" emphasis="strong" style={{ fontSize: '0.65rem' }}>
                +1 Tag
              </DBTag>
            </DBStack>
          )}
          <ZeitFelder value={config} onChange={teil => setEingabe(prev => ({ ...prev, ...teil }))} />
          <DBStack direction="row" justifyContent="center" gap="x-small">
            <DBButton type="button" variant="outlined" size="small" onClick={onSchliessen}>
              Verwerfen
            </DBButton>
            <DBButton type="button" variant="brand" size="small" onClick={uebernehmen} disabled={!vollstaendig}>
              Fertig
            </DBButton>
          </DBStack>
        </DBStack>
      </Gruppe>
    </div>
  );
}
