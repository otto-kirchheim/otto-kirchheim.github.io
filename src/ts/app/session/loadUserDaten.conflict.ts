import type { CustomTableTypes } from '@/shared/ui/custom-table/CustomTable';
import type { CustomHTMLTableElement, UserDatenServer } from '@/types';
import type { TStorageData } from '@/shared/lib/storage/Storage';
import { resourceDefs } from '@/shared/lib/ressource/resourceConfig';
import dayjs from 'dayjs';
import { normalizeRows, rowDiffersFromServer, rowMatchesMonth, serverHatZeileGeaendert } from './loadUserDaten.helpers';
import { HINWEIS_SERVER_GEAENDERT } from '@/shared/ui/custom-table/tableReducer';
import { PROFIL_BESCHREIBUNG, type UnterschiedNachMonat } from './loadUserDaten.sync';

/**
 * Ordnet die Unterschiede den Storage-Keys der Ressourcen zu und sammelt je Key die betroffenen Monate.
 *
 * @param vorhanden - Erkannte Unterschiede.
 * @returns Storage-Key auf die Monate mit Unterschied; Beschreibungen ohne Storage-Zuordnung fehlen.
 */
export function createChangedMonthsByStorage(vorhanden: UnterschiedNachMonat[]): Map<TStorageData, Set<number>> {
  const beschreibungToStorage: Partial<Record<UnterschiedNachMonat['beschreibung'], TStorageData>> = Object.fromEntries(
    resourceDefs().map(resource => [resource.beschreibung, resource.storageKey as TStorageData]),
  );

  const changedMonthsByStorage = new Map<TStorageData, Set<number>>();
  vorhanden.forEach(unterschied => {
    const storageName = beschreibungToStorage[unterschied.beschreibung];
    if (!storageName) return;

    const months = changedMonthsByStorage.get(storageName) ?? new Set<number>();
    months.add(unterschied.monat);
    changedMonthsByStorage.set(storageName, months);
  });

  return changedMonthsByStorage;
}

/**
 * Gruppiert die Unterschiede nach Ressourcenbeschreibung.
 *
 * @param vorhanden - Erkannte Unterschiede.
 * @returns Beschreibung der Ressource auf ihre Unterschiede.
 */
export function groupUnterschiedeByResource(vorhanden: UnterschiedNachMonat[]): Map<string, UnterschiedNachMonat[]> {
  const grouped = new Map<string, UnterschiedNachMonat[]>();

  vorhanden.forEach(unterschied => {
    const key = unterschied.beschreibung;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(unterschied);
  });

  return grouped;
}

/**
 * Baut die Zählzeile eines Monats: Anzahl der Einträge (Datensätze, nicht Tage) lokal und auf dem Server, dazu
 * welche Einträge nur auf einer Seite vorkommen. Bei gleicher Anzahl ist das der einzige Hinweis auf den Unterschied.
 *
 * @param unterschied - Unterschied eines Monats.
 * @returns HTML-Text ohne Monatsname.
 */
function buildZaehlText(unterschied: UnterschiedNachMonat): string {
  const eintraege = (anzahl: number): string => `<strong>${anzahl}</strong> ${anzahl === 1 ? 'Eintrag' : 'Einträge'}`;
  const abweichend = [
    unterschied.nurLokal > 0 ? `<strong>${unterschied.nurLokal}</strong> nur lokal` : '',
    unterschied.nurServer > 0 ? `<strong>${unterschied.nurServer}</strong> nur auf dem Server` : '',
    unterschied.geaendert > 0 ? `<strong>${unterschied.geaendert}</strong> auf dem Server geändert` : '',
  ].filter(Boolean);
  const zusatz = abweichend.length > 0 ? ` – davon ${abweichend.join(', ')}` : '';
  return `${eintraege(unterschied.lokal)} lokal, ${eintraege(unterschied.server)} auf dem Server${zusatz}`;
}

/**
 * Baut den HTML-Text des Konfliktdialogs: je Ressource die Monate mit lokalem und Serverwert.
 * Sortiert die Listen in `grouped` dabei nach Monat (in place).
 *
 * @param grouped - Unterschiede je Ressource.
 * @returns HTML für den Konfliktdialog.
 */
export function buildUnterschiedeMessage(grouped: Map<string, UnterschiedNachMonat[]>): string {
  const unterschiedeText = Array.from(grouped.entries())
    .map(([ressource, unterschiede]) => {
      if (ressource === PROFIL_BESCHREIBUNG) {
        return `<li><strong>${ressource}:</strong><br/>hier noch nicht gespeichert, auf dem Server inzwischen geändert</li>`;
      }
      const sortedUnterschiede = unterschiede.sort((a, b) => a.monat - b.monat);
      const monatDetails = sortedUnterschiede
        .map(
          unterschied =>
            `${dayjs()
              .month(unterschied.monat - 1)
              .format('MMM')}: ${buildZaehlText(unterschied)}`,
        )
        .join('<br/>');

      return `<li><strong>${ressource}:</strong><br/><span style="margin-left: 0.85rem; display: block; font-size: clamp(0.92rem, 2.7vw, 0.98rem); line-height: 1.35;">${monatDetails}</span></li>`;
    })
    .join('');

  return `
      <b>Unterschiede erkannt:</b><br/>
      <ul style="margin: 0.5rem 0; padding-left: 1.5rem; font-size: clamp(0.95rem, 2.8vw, 1rem); line-height: 1.35;">
        ${unterschiedeText}
      </ul>
      <span style="opacity: 0.85; display: block; font-size: clamp(0.92rem, 2.6vw, 0.98rem); line-height: 1.35;">
        Wählen Sie: Serverdaten übernehmen oder lokale Daten behalten und überprüfen.
      </span>
    `;
}

/**
 * Bereitet die Unterschiede für das Konflikt-Hinweisbanner auf.
 *
 * @param grouped - Unterschiede je Ressource.
 * @returns Ressourcenname mit aufsteigend sortierten, eindeutigen Monaten; Monat 0 (ohne erkennbaren Monat) entfällt.
 */
export function buildReviewResources(
  grouped: Map<string, UnterschiedNachMonat[]>,
): { name: string; months: number[] }[] {
  return Array.from(grouped.entries()).map(([name, unterschiede]) => ({
    name,
    months: [...new Set(unterschiede.map(unterschied => unterschied.monat).filter(month => month > 0))].sort(
      (a, b) => a - b,
    ),
  }));
}

/**
 * Markiert Zeilen der Tabelle für AutoSave, damit sie gesendet werden: Zeilen der betroffenen Monate, deren Inhalt vom
 * Serverstand abweicht. Zeilen, die auf beiden Seiten gleich sind, bleiben unberührt -- ein Update ohne Änderung
 * erhöht auf dem Server nur `updatedAt`. Zeilen, die der Server nicht kennt, behandelt `reconcileRowsAsDeleted`.
 * Ohne Monate oder ohne Tabelle im DOM passiert nichts.
 *
 * @param selector - CSS-Selektor der Tabelle.
 * @param storageName - Storage-Key der Ressource.
 * @param changedMonths - Betroffene Monate (1-12).
 * @param serverRows - Serverbestand der Ressource, gegen den der Inhalt verglichen wird.
 */
export function markRowsForAutosave(
  selector: string,
  storageName: TStorageData,
  changedMonths: Set<number>,
  serverRows: CustomTableTypes[],
): void {
  if (changedMonths.size === 0) return;

  const table = document.querySelector<CustomHTMLTableElement>(selector);
  if (!table) return;

  const serverById = new Map(
    serverRows.filter(row => typeof row._id === 'string').map(row => [row._id as string, row] as const),
  );

  table.instance.rows.markRowsDirtyByMatch(cells => {
    if (![...changedMonths].some(month => rowMatchesMonth(storageName, cells, month))) return false;
    const serverRow = typeof cells._id === 'string' ? serverById.get(cells._id) : undefined;
    // Ohne Serverzeile (neue Zeile oder unbekannte Id) entscheidet der Abgleich; hier nur echte Abweichungen.
    return serverRow === undefined ? typeof cells._id !== 'string' : rowDiffersFromServer(cells, serverRow);
  });
}

/**
 * Beschriftet lokal geänderte oder gelöschte Zeilen, die der Server seit ihrem Basisstand geändert hat
 * ("Auf dem Server geändert"), damit sie im Modus "Vergleichen" erkennbar sind. Ohne Tabelle im DOM passiert nichts.
 *
 * @param selector - CSS-Selektor der Tabelle.
 * @param serverRows - Serverbestand der Ressource.
 */
export function markServerChangedRows(selector: string, serverRows: CustomTableTypes[]): void {
  const table = document.querySelector<CustomHTMLTableElement>(selector);
  if (!table?.instance?.rows) return;

  const serverById = new Map(
    serverRows.filter(row => typeof row._id === 'string').map(row => [row._id as string, row] as const),
  );
  table.instance.rows.setHinweise(row => {
    const serverRow = row._id ? serverById.get(row._id) : undefined;
    if (!serverRow) return null;
    const lokal = { ...row.cells, __localState: row._state === 'error' ? row._errorState : row._state };
    return serverHatZeileGeaendert({ ...lokal, __updatedAt: row._updatedAt }, serverRow)
      ? HINWEIS_SERVER_GEAENDERT
      : null;
  });
  table.instance.drawRows();
}

/**
 * Gleicht die Tabelle mit dem Serverbestand ab (`reconcileDeletedRows`) und zeichnet sie bei Änderungen neu.
 *
 * @typeParam T - Zeilentyp der Ressource.
 * @param selector - CSS-Selektor der Tabelle.
 * @param storageName - Storage-Key der Ressource.
 * @param serverData - Aktueller Serverbestand.
 * @param changedMonths - Zu prüfende Monate; leer bedeutet alle Zeilen.
 * @returns Anzahl abgeglichener Zeilen; 0 ohne Tabelle.
 */
export function reconcileRowsAsDeleted<T extends CustomTableTypes = CustomTableTypes>(
  selector: string,
  storageName: TStorageData,
  serverData: T[],
  changedMonths: Set<number>,
): number {
  const tableEl = document.querySelector<CustomHTMLTableElement>(selector);
  if (!tableEl?.instance?.rows) return 0;

  /**
   * Trifft Zeilen der geänderten Monate; ohne Monatsangabe alle.
   *
   * @param cells - Zellen einer Tabellenzeile.
   * @returns `true`, wenn die Zeile abgeglichen werden soll.
   */
  const matcher = (cells: unknown): boolean =>
    changedMonths.size === 0 || [...changedMonths].some(month => rowMatchesMonth(storageName, cells, month));

  const count = tableEl.instance.rows.reconcileDeletedRows(serverData, matcher);
  if (count > 0) tableEl.instance.drawRows();
  return count;
}

/**
 * Normalisiert Server-Zeilen für den Konfliktabgleich (`normalizeRows`).
 *
 * @typeParam T - Zeilentyp.
 * @param rows - Rohdaten vom Server.
 * @returns Zeilen-Array.
 */
export function normalizeServerRowsForConflict<T>(rows: unknown): T[] {
  return normalizeRows<T>(rows);
}

/**
 * Gleicht die Tabellen aller Ressourcen mit einem Serverkonflikt ab: markiert lokale Zeilen der abweichenden
 * Monate fuer AutoSave und behandelt Zeilen, die nur der Server kennt, als geloescht.
 *
 * @param dataServer - Serverstand der Konflikt-Ressourcen (`syncLoadedYearResources`).
 * @param changedMonthsByStorage - Abweichende Monate je Storage-Key (`createChangedMonthsByStorage`).
 * @param reihenfolge - `'markieren-zuerst'` (Vergleichen & manuell speichern) oder `'abgleichen-zuerst'` (Lokale behalten).
 */
export function applyConflictToTables(
  dataServer: Partial<UserDatenServer>,
  changedMonthsByStorage: Map<TStorageData, Set<number>>,
  reihenfolge: 'markieren-zuerst' | 'abgleichen-zuerst',
): void {
  for (const resource of resourceDefs()) {
    if (!(resource.key in dataServer)) continue;

    const storageKey = resource.storageKey as TStorageData;
    const selector = `#${resource.tableId}`;
    const months = changedMonthsByStorage.get(storageKey) ?? new Set<number>();
    const serverRows = normalizeServerRowsForConflict<CustomTableTypes>(dataServer[resource.key]);

    if (reihenfolge === 'markieren-zuerst') markRowsForAutosave(selector, storageKey, months, serverRows);
    reconcileRowsAsDeleted(selector, storageKey, serverRows, months);
    if (reihenfolge === 'abgleichen-zuerst') markRowsForAutosave(selector, storageKey, months, serverRows);
    markServerChangedRows(selector, serverRows);
  }
}
