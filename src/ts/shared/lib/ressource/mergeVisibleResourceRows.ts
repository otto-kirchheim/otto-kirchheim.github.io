import type { CustomTable, CustomTableTypes, Row, RowState } from '@/shared/ui/custom-table/CustomTable';
import Storage from '@/shared/lib/storage/Storage';
import { getStoredMonatJahr } from '@/shared/lib/date/dateStorage';
import normalizeResourceRows from './normalizeResourceRows';
import { type ResourceKind, isRowInMonat, resourceDef, storageKeyOf } from './resourceConfig';

/**
 * Schreibt nur die aktuell sichtbaren Monatszeilen zurück in den Storage und behält
 * alle übrigen Monate des bereits geladenen Jahres unverändert bei. Der Zeilenzustand wird als
 * `__localState` bzw. bei Fehlern als `__errorMessage`/`__errorState` mitgespeichert. Eine ausgeblendete
 * Tabellenzeile ersetzt ihren Storage-Stand, wenn sie den Monat gerade verlassen hat oder einer der beiden Stände
 * ungesendet ist.
 *
 * @typeParam T - Zeilentyp der Ressource.
 * @param resource - Ressourcenart (bestimmt Storage-Key und Monatsermittlung).
 * @param table - Tabelle mit den aktuellen Zeilen.
 * @returns Neue Gesamtliste fuer den Storage; nur die Tabellenzeilen, wenn diese Monate
 *   ausserhalb des aktiven enthalten und ungefiltert sind (dann ersetzen sie den Storage komplett).
 */
export default function mergeVisibleResourceRows<T extends CustomTableTypes>(
  resource: ResourceKind,
  table: CustomTable<T>,
): T[] {
  const resourceMeta = resourceDef(resource);
  const storageKey = storageKeyOf(resource);
  const activeMonat = getStoredMonatJahr().monat;

  const rawRowsCandidate =
    typeof table.getRows === 'function' ? table.getRows() : Array.isArray(table.rows?.array) ? table.rows.array : [];
  const rawRows = Array.isArray(rawRowsCandidate) ? rawRowsCandidate : [];

  const filteredRowsCandidate =
    typeof table.rows?.getFilteredRows === 'function' ? table.rows.getFilteredRows() : rawRows;
  const filteredRows = Array.isArray(filteredRowsCandidate) ? filteredRowsCandidate : rawRows;

  /**
   * Wandelt eine Zeile in den Storage-Datensatz um (Zellen plus Zustand bzw. Fehlerinfo).
   *
   * @param row - Tabellenzeile.
   * @returns Zellen mit `__localState` oder `__errorMessage`/`__errorState` (plus `__updatedAt`, falls bekannt).
   */
  const toStorage = (row: Row<T>): T => {
    // Basisstand mitspeichern: nach einem Reload erkennt der Abgleich damit serverseitige Aenderungen.
    const basis = row._updatedAt ? { __updatedAt: row._updatedAt } : {};
    if (row._state === 'error' && row._errorMessage)
      return {
        ...(row.cells as T),
        ...basis,
        __errorMessage: row._errorMessage,
        __errorState: row._errorState ?? 'new',
      };
    return { ...(row.cells as T), ...basis, __localState: row._state as Exclude<RowState, 'error'> };
  };

  const allRows = rawRows.map(toStorage);
  const visibleRows = filteredRows.map(toStorage);

  const shouldMergeWithStoredYear =
    filteredRows.length < rawRows.length ||
    allRows.length === 0 ||
    allRows.every(row => isRowInMonat(resourceMeta, row, activeMonat));

  if (!shouldMergeWithStoredYear) {
    return allRows;
  }

  const existingRows = normalizeResourceRows<T>(Storage.get<unknown>(storageKey, { default: [] }));
  const idOf = (row: T): string | undefined => (row as { _id?: string })._id;
  const offen = (row: T): boolean => {
    const meta = row as { __localState?: string; __errorMessage?: string };
    return meta.__errorMessage !== undefined || (meta.__localState ?? 'unchanged') !== 'unchanged';
  };
  const sichtbar = new Set(visibleRows.map(idOf));
  const ausgeblendet = new Map(allRows.filter(row => !sichtbar.has(idOf(row))).map(row => [idOf(row), row]));

  const preservedRows = existingRows.flatMap(row => {
    const id = idOf(row);
    const imMonat = isRowInMonat(resourceMeta, row, activeMonat);
    if (!id) return imMonat ? [] : [row];
    if (sichtbar.has(id)) return [];
    const tabellenZeile = ausgeblendet.get(id);
    if (tabellenZeile && (imMonat || offen(tabellenZeile) || offen(row))) return [tabellenZeile];
    return imMonat ? [] : [row];
  });

  return [...preservedRows, ...visibleRows];
}
