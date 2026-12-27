import { useCallback, useEffect, useMemo, useState } from 'react';

import { Gruppe } from '@/shared/ui/gruppe/Gruppe';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import { confirmDialog } from '@/shared/ui/dialog/confirmDialog';
import dayjs from '@/shared/lib/date/configDayjs';
import {
  deleteVorgabeByYear,
  fetchVorgabeByYear,
  fetchVorgabenYears,
  upsertVorgabeByYear,
  type BackendVorgabe,
} from '../api/api';
import { DBButton, DBHeadingH5, DBStack } from '@db-ux/react-core-components';
import { DbAuswahl, DbFeld } from '@/shared/ui/form/DbFeld';
import { TB_VALUES } from '@otto-kirchheim/nebengeld-shared';

const MONATE = Array.from({ length: 12 }, (_, index) => index + 1);

/**
 * Editor für die Geld-Vorgaben (VorgabenGeld) je Jahr: Monatseinträge mit Beträgen pro Feld anlegen, ändern, speichern und löschen.
 */
export function AdminVorgabenEditor() {
  const [entries, setEntries] = useState<BackendVorgabe[]>([]);
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [monthEntries, setMonthEntries] = useState<Array<{ key: number; value: Record<string, string | undefined> }>>(
    [],
  );
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const GELD_FIELDS = [
    ...TB_VALUES,
    'PrivatPKWTarif',
    'PrivatPKWBeamter',
    'Fahrentsch',
    'A',
    'B',
    'C',
    'SIPO',
    'GKR',
    'TE8',
    'TE14',
    'TE24',
    'BE8',
    'BE14',
    'LRE1',
    'LRE2',
    'LRE3',
  ] as const;

  const sortedYears = useMemo(() => [...entries].sort((a, b) => b._id - a._id), [entries]);

  /**
   * Wandelt Backend-Vorgaben in den Formularzustand um.
   *
   * @param data - Vorgaben-Einträge aus dem Backend (optional).
   * @returns Nach Monat sortierte Einträge; Zahlen als Text, nicht-numerische Werte als `undefined`.
   */
  function toFormEntries(data: BackendVorgabe['Vorgaben'] | undefined) {
    return [...(data ?? [])]
      .map(entry => ({
        key: entry.key,
        value: Object.fromEntries(
          Object.entries(entry.value ?? {}).map(([field, value]) => [
            field,
            typeof value === 'number' && Number.isFinite(value) ? String(value) : undefined,
          ]),
        ),
      }))
      .sort((a, b) => a.key - b.key);
  }

  /**
   * Parst eine Zahl mit Komma oder Punkt als Dezimaltrenner.
   *
   * @param raw - Eingabetext, Dezimalkomma erlaubt.
   * @returns Die Zahl oder `undefined` bei leerer/ungültiger Eingabe.
   */
  function parseLocalizedNumber(raw: string): number | undefined {
    const normalized = raw.trim().replace(',', '.');
    if (!normalized) return undefined;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  /**
   * Wählt ein Jahr und befüllt das Formular aus den lokalen Daten oder, falls dort nicht vorhanden, vom Backend.
   *
   * @param year - Zu ladendes Jahr.
   * @param currentEntries - Bereits geladene Jahre statt des State-Stands (direkt nach dem Laden, bevor der State aktualisiert ist).
   */
  async function handleSelectYear(year: number, currentEntries?: BackendVorgabe[]) {
    setSelectedYear(year);
    const source = currentEntries ?? entries;
    const local = source.find(v => v._id === year);
    if (local) {
      setMonthEntries(toFormEntries(local.Vorgaben));
      return;
    }
    const fetched = await fetchVorgabeByYear(year);
    setMonthEntries(toFormEntries(fetched.Vorgaben));
  }

  // Der Mount-Effect ruft sie per queueMicrotask auf: ein synchroner Aufruf im Effect-Body
  // loeste react-hooks/set-state-in-effect aus (reload setzt synchron setLoading).
  /**
   * Lädt alle Jahre der Vorgaben und wählt, falls noch keines gewählt ist, das neueste.
   *
   * @returns Die geladenen Jahre.
   */
  const reload = useCallback(async (): Promise<BackendVorgabe[]> => {
    setLoading(true);
    try {
      const years = await fetchVorgabenYears();
      setEntries(years);
      if (!selectedYear && years.length > 0) {
        const nextYear = Math.max(...years.map(v => v._id));
        await handleSelectYear(nextYear, years);
      }
      return years;
    } finally {
      setLoading(false);
    }
    // `handleSelectYear` ist hier bewusst keine Dep: es wird nur als initialer Fallback gebraucht
    // (kein Jahr gewaehlt -> neuestes laden); die spaeteren Aufrufe kommen aus Event-Handlern, die
    // bewusst die aktuelle Funktion nutzen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedYear]);

  /**
   * Legt nach Abfrage ein neues Jahr (ab 2020) im Formular an; der Januar-Eintrag uebernimmt den letzten Stand des juengsten
   * frueheren Jahres (alle Monatseintraege zusammengefuehrt, wie `findByYear` im Backend). Ein vorhandenes Jahr wird nur
   * gewaehlt. Gespeichert wird erst per Speichern.
   */
  async function handleCreateYear() {
    const input = window.prompt('Neues Jahr fuer Vorgaben:', `${dayjs().year()}`);
    if (!input) return;
    const year = Number.parseInt(input, 10);
    if (!Number.isInteger(year) || year < 2020) {
      createSnackBar({ message: 'Ungueltiges Jahr', status: 'error', timeout: 2500 });
      return;
    }
    if (entries.some(v => v._id === year)) {
      await handleSelectYear(year);
      return;
    }
    const vorjahr = sortedYears.find(v => v._id < year);
    const letzterStand = Object.assign({}, ...toFormEntries(vorjahr?.Vorgaben).map(entry => entry.value));
    setSelectedYear(year);
    setMonthEntries([{ key: 1, value: letzterStand }]);
  }

  const freieMonate = MONATE.filter(monat => !monthEntries.some(entry => entry.key === monat));

  /**
   * Hängt einen leeren Monatseintrag an: der Monat nach dem letzten, sonst der erste freie.
   */
  function addMonthEntry() {
    const folgemonat = Math.max(0, ...monthEntries.map(entry => entry.key)) + 1;
    const key = freieMonate.includes(folgemonat) ? folgemonat : freieMonate[0];
    if (key === undefined) return;
    setMonthEntries(current => [...current, { key, value: {} }]);
  }

  /**
   * Entfernt einen Monatseintrag aus dem Formular.
   *
   * @param index - Index des Monatseintrags.
   */
  function removeMonthEntry(index: number) {
    setMonthEntries(current => current.filter((_, i) => i !== index));
  }

  /**
   * Ändert den Monat eines Eintrags; der Januar-Eintrag (Monat 1) bleibt unverändert.
   *
   * @param index - Index des Monatseintrags.
   * @param month - Neuer Monat (die Auswahl bietet nur freie Monate an).
   */
  function updateMonthKey(index: number, month: number) {
    setMonthEntries(current => {
      const next = [...current];
      if (next[index]?.key === 1) return current;
      next[index] = { ...next[index], key: month };
      return next;
    });
  }

  /**
   * Setzt oder entfernt den Betrag eines Feldes in einem Monatseintrag.
   *
   * @param index - Index des Monatseintrags.
   * @param field - Feldname des Betrags.
   * @param inputValue - Eingabetext; Komma wird zu Punkt, leer entfernt das Feld.
   */
  function updateField(index: number, field: string, inputValue: string) {
    setMonthEntries(current => {
      const next = [...current];
      const currentEntry = next[index];
      const value = { ...(currentEntry?.value ?? {}) };
      const normalized = inputValue.replace(',', '.');
      if (normalized.trim() === '') delete value[field];
      else value[field] = normalized;
      next[index] = { ...currentEntry, value };
      return next;
    });
  }

  /**
   * Wandelt den Formularzustand in numerische Backend-Werte um.
   *
   * @param raw - Formularzustand der Monatseinträge.
   * @returns Nach Monat sortierte Einträge mit Monat 1–12; nicht parsbare Beträge entfallen.
   */
  function normalizeEntries(raw: Array<{ key: number; value: Record<string, string | undefined> }>) {
    return [...raw]
      .filter(entry => Number.isInteger(entry.key) && entry.key >= 1 && entry.key <= 12)
      .map(entry => ({
        key: entry.key,
        value: Object.fromEntries(
          Object.entries(entry.value ?? {})
            .map(([field, rawValue]) => [field, parseLocalizedNumber(rawValue ?? '')] as const)
            .filter(([, value]) => typeof value === 'number' && Number.isFinite(value)),
        ),
      }))
      .sort((a, b) => a.key - b.key);
  }

  /**
   * Speichert die Monatswerte des gewählten Jahres; ohne gültigen Monatseintrag erscheint eine Fehlermeldung.
   */
  async function handleSave() {
    if (!selectedYear) return;
    const parsed = normalizeEntries(monthEntries);

    if (parsed.length === 0) {
      createSnackBar({
        message: 'Mindestens ein gueltiger Monatseintrag ist erforderlich.',
        status: 'error',
        timeout: 3000,
      });
      return;
    }

    if (new Set(parsed.map(entry => entry.key)).size !== parsed.length) {
      createSnackBar({
        message: 'Jeder Monat darf nur einmal vorkommen. Bitte den doppelten Eintrag entfernen.',
        status: 'error',
        timeout: 5000,
      });
      return;
    }

    setSaving(true);
    try {
      const updated = await upsertVorgabeByYear(selectedYear, parsed);
      setEntries(current => {
        const withoutYear = current.filter(entry => entry._id !== selectedYear);
        return [...withoutYear, updated].sort((a, b) => b._id - a._id);
      });
      setMonthEntries(toFormEntries(updated.Vorgaben));
    } finally {
      setSaving(false);
    }
  }

  /**
   * Löscht nach Bestätigung das gewählte Jahr und wählt das nächste verbleibende.
   */
  async function handleDelete() {
    if (!selectedYear) return;
    if (!(await confirmDialog(`Vorgaben für ${selectedYear} wirklich löschen?`))) return;
    setSaving(true);
    try {
      await deleteVorgabeByYear(selectedYear);
      const years = await reload();
      const nextYears = years.filter(v => v._id !== selectedYear).map(v => v._id);
      const next = nextYears[0] ?? null;
      setSelectedYear(next);
      setMonthEntries(next ? toFormEntries(years.find(v => v._id === next)?.Vorgaben) : []);
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    queueMicrotask(() => void reload());
    // Einmalig beim Mount: `reload` aendert seine Identitaet mit `selectedYear`; als Dep wuerde der
    // Effect nach der ersten Jahreswahl unnoetig erneut laden.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <DBStack direction="row" gap="none" alignment="center" justifyContent="space-between" className="luft-unten-sm">
        <DBHeadingH5 className="ohne-luft-unten">VorgabenGeld</DBHeadingH5>
        <DBButton type="button" variant="outlined" size="small" onClick={handleCreateYear} data-disabler>
          Jahr anlegen
        </DBButton>
      </DBStack>

      <div className="raster luft-unten-sm abstand-2">
        <div className="sp-md-4">
          <DbAuswahl
            beschriftung="Jahr"
            beschriftungZeigen
            value={selectedYear ?? ''}
            onChange={e => handleSelectYear(Number((e.target as HTMLSelectElement).value))}
            disabled={loading || saving}
          >
            <option value="" disabled>
              Bitte wählen
            </option>
            {sortedYears.map(v => (
              <option key={v._id} value={v._id}>
                {v._id}
              </option>
            ))}
            {selectedYear && !sortedYears.some(v => v._id === selectedYear) && (
              <option value={selectedYear}>{selectedYear}</option>
            )}
          </DbAuswahl>
        </div>
      </div>

      <DBStack direction="row" gap="none" alignment="center" justifyContent="space-between" className="luft-unten-xs">
        <label className="ohne-luft-unten">Monatswerte</label>
        <DBButton
          type="button"
          variant="outlined"
          size="small"
          onClick={addMonthEntry}
          disabled={loading || saving || !selectedYear || freieMonate.length === 0}
          data-disabler
        >
          Monat hinzufügen
        </DBButton>
      </DBStack>

      <DBStack direction="column" gap="small">
        {monthEntries.length === 0 && <p className="farbe-gedaempft ohne-luft-unten">Keine Monatswerte vorhanden.</p>}

        {monthEntries.map((entry, index) => (
          <Gruppe key={index}>
            <DBStack
              direction="row"
              gap="none"
              alignment="center"
              justifyContent="space-between"
              className="luft-unten-xs"
            >
              <DBStack direction="row" gap="x-small" alignment="center">
                <DbAuswahl
                  beschriftung="Monat"
                  beschriftungZeigen
                  dicht
                  huelleStyle={{ width: '5.5rem' }}
                  value={entry.key}
                  onChange={e => updateMonthKey(index, Number((e.target as HTMLSelectElement).value))}
                  disabled={loading || saving || !selectedYear || entry.key === 1}
                >
                  {MONATE.filter(monat => monat === entry.key || freieMonate.includes(monat)).map(monat => (
                    <option key={monat} value={monat}>
                      {monat}
                    </option>
                  ))}
                </DbAuswahl>
              </DBStack>

              <DBButton
                type="button"
                variant="outlined"
                data-color="critical"
                size="small"
                onClick={() => removeMonthEntry(index)}
                disabled={loading || saving || !selectedYear || monthEntries.length <= 1}
                data-disabler
              >
                Entfernen
              </DBButton>
            </DBStack>

            <div className="raster abstand-2">
              {GELD_FIELDS.map(field => (
                <div className="sp-md-6 sp-xl-4" key={field}>
                  <DbFeld
                    beschriftung={field}
                    beschriftungZeigen
                    dicht
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={entry.value[field] ?? ''}
                    onChange={e => updateField(index, field, (e.target as HTMLInputElement).value)}
                    disabled={loading || saving || !selectedYear}
                  />
                </div>
              ))}
            </div>
          </Gruppe>
        ))}
      </DBStack>

      <DBStack direction="row" gap="x-small" className="luft-oben-sm">
        <DBButton
          type="button"
          variant="brand"
          onClick={handleSave}
          disabled={saving || loading || !selectedYear}
          data-disabler
        >
          {saving ? 'Speichert...' : 'Speichern'}
        </DBButton>
        <DBButton
          type="button"
          variant="outlined"
          data-color="critical"
          onClick={handleDelete}
          disabled={saving || loading || !selectedYear}
          data-disabler
        >
          Löschen
        </DBButton>
      </DBStack>
    </div>
  );
}
