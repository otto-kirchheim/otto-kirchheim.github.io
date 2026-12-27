import type { IDatenEWT, IDatenN } from '@/types';
import { syncFieldsFromEwtRows } from '@/shared/lib/ressource/syncFieldsFromEwtRows';

/**
 * Überträgt geänderte EWT-Zeiten (`beginE`/`endeE`) als `Beginn`/`Ende` in die per `EWT`-Referenz verknüpften Neben-Zeilen (Storage und offene Tabelle).
 *
 * @param updatedEwtRows - Geänderte EWT-Zeilen; ohne `_id` werden sie ignoriert.
 * @param verschoben - Ids der EWT, deren Tag geändert wurde; verknüpfte Zeilen wandern mit.
 * @param neu - Ids gerade erst gespeicherter EWT; ungesendete Zeilen desselben Tags werden damit verknüpft.
 */
export default function syncNebengeldTimesFromEwtRows(
  updatedEwtRows: IDatenEWT[],
  verschoben?: readonly string[],
  neu?: readonly string[],
): void {
  syncFieldsFromEwtRows<IDatenN>(updatedEwtRows, {
    storageKey: 'dataN',
    tableId: 'tableN',
    resource: 'N',
    titel: 'Nebenbezug',
    verschoben,
    neu,
    // Ohne Zeiten bleiben die bisherigen: Leeres lehnt der Server ab.
    deriveFields: ewt => (ewt.beginE && ewt.endeE ? { Beginn: ewt.beginE, Ende: ewt.endeE } : {}),
  });
}
