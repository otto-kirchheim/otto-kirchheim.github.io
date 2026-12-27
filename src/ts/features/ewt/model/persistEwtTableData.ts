import type { IDatenEWT } from '@/types';
import type { CustomTable } from '@/shared/ui/custom-table/CustomTable';
import { publishEvent } from '@/shared/lib/events/appEvents';
import Storage from '@/shared/lib/storage/Storage';
import normalizeResourceRows from '@/shared/lib/ressource/normalizeResourceRows';
import mergeVisibleResourceRows from '@/shared/lib/ressource/mergeVisibleResourceRows';
import { default as tableToArray } from '@/shared/lib/ressource/tableToArray';
import calculateBuchungstagEwt from './calculateBuchungstagEwt';
import dayjs from '@/shared/lib/date/configDayjs';

/**
 * Schreibt die sichtbaren EWT-Zeilen in den Storage. Vorher wird `Buchungstag` neu berechnet und bei Abweichung in die Live-Zeile übernommen (Tabelle wird neu gezeichnet). Danach gehen die Events `ewt:persisted` (mit den Ids, deren Tag sich geändert hat) und `data:changed` raus.
 *
 * @param ft - EWT-Tabelle.
 * @returns Zeilen, wie sie im Storage stehen.
 */
export default function persistEwtTableData(ft: CustomTable<IDatenEWT>): IDatenEWT[] {
  const rawRows = typeof ft.getRows === 'function' ? ft.getRows() : [];
  const liveRows = Array.isArray(rawRows) ? rawRows.filter(row => row._state !== 'deleted') : [];
  let hasLiveSyncChanges = false;

  normalizeResourceRows<IDatenEWT>(tableToArray<IDatenEWT>(ft)).forEach((row, index) => {
    const normalizedRow = {
      ...row,
      Buchungstag: calculateBuchungstagEwt(row),
    };

    const liveRow = liveRows[index];
    if (liveRow && liveRow.cells.Buchungstag !== normalizedRow.Buchungstag) {
      liveRow.cells = normalizedRow;
      hasLiveSyncChanges = true;
    }
  });

  if (hasLiveSyncChanges && typeof ft.drawRows === 'function') {
    ft.drawRows();
  }

  const alteTage = new Map(Storage.get<IDatenEWT[]>('dataE', { default: [] }).map(row => [row._id, row.Tag]));
  const mergedRows = mergeVisibleResourceRows('EWT', ft);
  const verschoben = mergedRows.flatMap(row => {
    const alterTag = row._id ? alteTage.get(row._id) : undefined;
    return alterTag && !dayjs(alterTag).isSame(row.Tag, 'day') ? [row._id as string] : [];
  });
  Storage.set('dataE', mergedRows);
  publishEvent('ewt:persisted', verschoben.length > 0 ? { rows: mergedRows, verschoben } : { rows: mergedRows });
  publishEvent('data:changed', { resource: 'all', action: 'sync' });
  return mergedRows;
}
