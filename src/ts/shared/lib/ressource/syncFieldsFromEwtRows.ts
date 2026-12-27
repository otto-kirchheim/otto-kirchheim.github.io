import type { CustomHTMLTableElement, IDatenEWT, TResourceKey } from '@/types';
import { default as Storage, type TStorageData } from '@/shared/lib/storage/Storage';
import { publishEvent } from '@/shared/lib/events/appEvents';
import dayjs from '@/shared/lib/date/configDayjs';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';

/** Meta-Felder einer Storage-Zeile (siehe `mergeVisibleResourceRows`). */
type StorageZeile = { __localState?: string; __errorMessage?: string; _id?: string };

/**
 * Übernimmt geänderte EWT-Felder (z.B. Beginn/Ende oder eine daraus abgeleitete Dauer) in eine
 * abhängige Ressource (Neben/EA), die per `EWT`-Referenz verknüpft ist — sowohl im Storage als
 * auch in der ggf. gerade geöffneten Live-`CustomTable`. Nur `deriveFields` (welche Felder aus
 * dem EWT-Datensatz abgeleitet werden) ist pro Ressource unterschiedlich. Ohne Änderung im Storage
 * bleibt auch die Tabelle unberührt.
 *
 * Wurde der Tag einer EWT geändert (`config.verschoben`), wandert der verknüpfte Eintrag mit und eine Snackbar weist
 * darauf hin. Hat die Ressource am Zieltag schon einen Eintrag, bleibt der Tag (der Server erlaubt nur einen je Tag),
 * mit Warnung. Geänderte Storage-Zeilen werden als `modified` markiert: ohne geöffnete Tabelle (Tab aus) sendet sie
 * sonst niemand.
 *
 * @typeParam T - Zeilentyp der abhängigen Ressource.
 * @param updatedEwtRows - Geänderte EWT-Zeilen; Zeilen ohne `_id` werden ignoriert.
 * @param config - `storageKey`/`tableId`/`resource` der abhängigen Ressource, `deriveFields`, das aus einer EWT-Zeile
 *   die zu übernehmenden Felder liefert, `titel` der Hinweise und `verschoben` (Ids der EWT mit neuem Tag).
 */
export function syncFieldsFromEwtRows<T extends { EWT?: string; Tag: string }>(
  updatedEwtRows: IDatenEWT[],
  config: {
    storageKey: TStorageData;
    tableId: string;
    resource: TResourceKey;
    deriveFields: (ewt: IDatenEWT) => Partial<T>;
    titel: string;
    verschoben?: readonly string[];
  },
): void {
  if (updatedEwtRows.length === 0) return;

  const ewtById = new Map<string, IDatenEWT>(updatedEwtRows.filter(e => e._id).map(e => [e._id as string, e]));

  /**
   * Prüft, ob `patch` mindestens einen Wert enthält, der vom aktuellen Zielwert abweicht.
   *
   * @param target - Aktuelle Zeile.
   * @param patch - Abgeleitete Felder.
   * @returns `true`, wenn ein Feld abweicht.
   */
  function hasChanges(target: T, patch: Partial<T>): boolean {
    return Object.entries(patch).some(([key, value]) => (target as Record<string, unknown>)[key] !== value);
  }

  const currentData = Storage.get<(T & StorageZeile)[]>(config.storageKey, { default: [] });
  const aktiv = currentData.filter(item => item.__localState !== 'deleted');
  const neueTage = new Map<string, string>();
  const hinweise: string[] = [];
  const warnungen: string[] = [];

  /**
   * @param tag - Datum als `DD.MM.YYYY`.
   * @returns Datum als `DD.MM.`.
   */
  const kurz = (tag: string): string => dayjs(tag, 'DD.MM.YYYY').format('DD.MM.');

  for (const item of aktiv) {
    if (!item.EWT || !config.verschoben?.includes(item.EWT)) continue;
    const ewt = ewtById.get(item.EWT);
    if (!ewt) continue;
    const ziel = dayjs(ewt.Tag).format('DD.MM.YYYY');
    if (ziel === item.Tag) continue;
    if (aktiv.some(other => other !== item && other.Tag === ziel)) {
      warnungen.push(
        `Am ${kurz(ziel)} gibt es schon einen Eintrag. Der mit der EWT verknüpfte bleibt am ${kurz(item.Tag)}, bitte von Hand anpassen.`,
      );
      continue;
    }
    neueTage.set(item.EWT, ziel);
    hinweise.push(`Verknüpften Eintrag vom ${kurz(item.Tag)} auf den ${kurz(ziel)} verschoben.`);
  }

  /**
   * @param item - Zeile.
   * @returns Zu übernehmende Felder; `null`, wenn die Zeile keine betroffene EWT hat oder nichts abweicht.
   */
  const patchFor = (item: T): Partial<T> | null => {
    const ewt = item.EWT ? ewtById.get(item.EWT) : undefined;
    if (!ewt) return null;
    const tag = neueTage.get(item.EWT as string);
    const patch: Partial<T> = { ...config.deriveFields(ewt), ...(tag ? { Tag: tag } : {}) };
    return hasChanges(item, patch) ? patch : null;
  };

  let storageChanged = false;
  const nextData = currentData.map(item => {
    if (item.__localState === 'deleted') return item;
    const patch = patchFor(item);
    if (!patch) return item;
    storageChanged = true;
    const offen =
      item._id && !item.__errorMessage && (item.__localState ?? 'unchanged') === 'unchanged'
        ? { __localState: 'modified' }
        : {};
    return { ...item, ...patch, ...offen };
  });

  if (warnungen.length > 0) {
    createSnackBar({
      message: `${config.titel}<br/>${warnungen.join('<br/>')}`,
      status: 'warning',
      timeout: 10000,
      fixed: true,
    });
  }
  if (!storageChanged) return;
  if (hinweise.length > 0) {
    createSnackBar({
      message: `${config.titel}<br/>${hinweise.join('<br/>')}`,
      status: 'info',
      timeout: 6000,
      fixed: true,
    });
  }
  Storage.set(config.storageKey, nextData);

  const el = document.querySelector<CustomHTMLTableElement<T>>(`#${config.tableId}`);
  const table = el?.instance ?? null;
  if (!table) return;

  const tableChanged = table.rows.patchCellsAsModified(row => {
    const patch = patchFor(row.cells as T);
    return patch ? { ...row.cells, ...patch } : null;
  });
  if (tableChanged && typeof table.drawRows === 'function') table.drawRows();
  if (tableChanged) publishEvent('data:changed', { resource: config.resource, action: 'update' });
}
