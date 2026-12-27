import type { IDatenEA, IDatenEWT } from '@/types';
import { syncFieldsFromEwtRows } from '@/shared/lib/ressource/syncFieldsFromEwtRows';
import calculateEaDauerFromEwt from './calculateEaDauerFromEwt';

/**
 * Überträgt die aus EWT abgeleitete Dauer (`calculateEaDauerFromEwt`) auf die passenden EA-Zeilen in Storage und Tabelle.
 *
 * @param updatedEwtRows - Geänderte EWT-Zeilen, deren Tage die EA-Dauer neu bestimmen.
 * @param verschoben - Ids der EWT, deren Tag geändert wurde; verknüpfte Zeilen wandern mit.
 * @param neu - Ids gerade erst gespeicherter EWT; ungesendete Zeilen desselben Tags werden damit verknüpft.
 */
export default function syncEaDurationFromEwtRows(
  updatedEwtRows: IDatenEWT[],
  verschoben?: readonly string[],
  neu?: readonly string[],
): void {
  syncFieldsFromEwtRows<IDatenEA>(updatedEwtRows, {
    storageKey: 'dataEA',
    tableId: 'tableEA',
    resource: 'EA',
    titel: 'Entgeltausgleich',
    verschoben,
    neu,
    // Ohne Zeiten bleibt die bisherige Dauer: Leeres lehnt der Server ab.
    deriveFields: ewt => (ewt.beginE && ewt.endeE ? { Dauer: calculateEaDauerFromEwt(ewt) } : {}),
  });
}
