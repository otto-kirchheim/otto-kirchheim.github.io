import dayjs from '@/shared/lib/date/configDayjs';
import { default as normalizeResourceRows } from '@/shared/lib/ressource/normalizeResourceRows';
import { resourceByStorageKey } from '@/shared/lib/ressource/resourceConfig';
import type { TStorageData } from '@/shared/lib/storage/Storage';

/**
 * Erkennt Fehlermeldungen, die auf eine ungültige/abgelaufene Session hindeuten.
 *
 * @param message - Fehlertext.
 * @returns `true`, wenn er auf Session-/Token-Probleme passt.
 */
export function isSessionErrorMessage(message: string): boolean {
  return /session ungültig|abgemeldet|token|erneuerung/i.test(message);
}

/**
 * Bringt Rohdaten in Array-Form: Arrays bleiben, ein Objekt aus Arrays (je Monat/Schlüssel)
 * wird flach zusammengeführt, alles andere ergibt `[]` (siehe `normalizeResourceRows`).
 *
 * @typeParam T - Zeilentyp.
 * @param rows - Rohdaten aus Storage oder Server.
 * @returns Zeilen-Array.
 */
export function normalizeRows<T>(rows: unknown): T[] {
  return normalizeResourceRows<T>(rows);
}

/**
 * Prüft, ob ein Wert ein Objekt mit String-`_id` ist, also schon auf dem Server existiert.
 *
 * @param value - Zu prüfender Wert.
 */
function hasStringId(value: unknown): boolean {
  return typeof value === 'object' && value !== null && typeof (value as { _id?: unknown })._id === 'string';
}

/**
 * Serialisiert eine Zeile stabil (Schlüssel sortiert) ohne Metafelder (`__*`, `_id`,
 * `updatedAt`, `createdAt`) und ohne `undefined`, damit Zeilen mit und ohne Id vergleichbar sind.
 *
 * @param row - Zeile oder beliebiger Wert (rekursiv).
 * @returns Kanonischer String.
 */
function serializeRowWithoutMeta(row: unknown): string {
  if (row === null || row === undefined) return JSON.stringify(row);
  if (typeof row !== 'object') return JSON.stringify(row);
  if (Array.isArray(row)) return `[${row.map(item => serializeRowWithoutMeta(item)).join(',')}]`;

  const normalized = Object.entries(row as Record<string, unknown>)
    .filter(
      ([key, value]) =>
        !key.startsWith('__') && !['_id', 'updatedAt', 'createdAt', '__v'].includes(key) && value !== undefined,
    )
    .sort(([left], [right]) => left.localeCompare(right));

  return `{${normalized.map(([key, value]) => `${JSON.stringify(key)}:${serializeRowWithoutMeta(value)}`).join(',')}}`;
}

/**
 * Prüft, ob eine lokale Zeile inhaltlich von der Serverzeile abweicht (ohne `_id`, Zeitstempel, Metafelder).
 *
 * @param local - Lokale Zeile.
 * @param server - Serverzeile derselben `_id`.
 * @returns `true` bei abweichendem Inhalt.
 */
export function rowDiffersFromServer(local: unknown, server: unknown): boolean {
  return serializeRowWithoutMeta(local) !== serializeRowWithoutMeta(server);
}

/**
 * Liest den Basisstand (`__updatedAt`, `updatedAt` des Serverdokuments) einer Rohzeile.
 *
 * @param row - Rohzeile aus Storage oder Server.
 * @returns Zeitpunkt in ms; `undefined`, wenn die Zeile keinen (gueltigen) Basisstand traegt.
 */
function updatedAtOf(row: unknown): number | undefined {
  const value = (row as { __updatedAt?: unknown } | null)?.__updatedAt;
  if (typeof value !== 'string') return undefined;
  const ms = dayjs(value).valueOf();
  return Number.isNaN(ms) ? undefined : ms;
}

/**
 * Prueft, ob der Server eine lokal offene Zeile (`modified`/`deleted`) inzwischen anders hat als zu dem
 * Zeitpunkt, auf dem die lokale Aenderung aufbaut: der Basisstand weicht ab UND der Inhalt ist verschieden.
 * Ohne Basisstand (Altbestand, lokal neue Zeile) gibt es keinen Vergleich -- die Geraeteuhr zaehlt nie.
 *
 * @param local - Lokale Rohzeile mit `__localState`.
 * @param server - Serverzeile derselben `_id`.
 * @returns `true` bei einer echten serverseitigen Aenderung.
 */
export function serverHatZeileGeaendert(local: unknown, server: unknown): boolean {
  const raw = local as { __localState?: unknown; __errorMessage?: unknown; __errorState?: unknown } | null;
  // Fehlerzeilen tragen ihren Ursprungszustand in `__errorState` (kein `__localState`, siehe `mergeVisibleResourceRows`).
  const state = raw?.__errorMessage ? raw.__errorState : raw?.__localState;
  if (state !== 'modified' && state !== 'deleted') return false;
  const basis = updatedAtOf(local);
  const aktuell = updatedAtOf(server);
  if (basis === undefined || aktuell === undefined || basis === aktuell) return false;
  return rowDiffersFromServer(local, server);
}

/**
 * Gleicht lokale Zeilen, die inhaltlich dem Server entsprechen, mit dessen Basisstand ab:
 * - Unveraenderte Zeilen (auch Altbestand ohne `__updatedAt`) uebernehmen den `__updatedAt` des Servers. Ohne das
 *   bliebe ein veralteter Basisstand stehen und die naechste lokale Aenderung loeste einen falschen Konflikt aus.
 * - Geaenderte Zeilen (`modified`), deren Inhalt der Server schon hat (z. B. Antwort ging verloren), gelten als
 *   gespeichert: sie werden zur Serverzeile (`unchanged`).
 * Zeilen mit Fehlermarke und Zeilen mit anderem Inhalt bleiben unberuehrt.
 *
 * @param localRows - Lokale Rohzeilen (Array wird nicht veraendert).
 * @param serverRows - Serverseitige Rohzeilen.
 * @returns Neues Array; dasselbe Array, wenn nichts anzupassen war.
 */
export function backfillBaselines<T>(localRows: T[], serverRows: unknown[]): T[] {
  const serverById = new Map<string, unknown>();
  for (const row of serverRows) {
    if (hasStringId(row) && updatedAtOf(row) !== undefined) serverById.set((row as { _id: string })._id, row);
  }
  if (serverById.size === 0) return localRows;

  let changed = false;
  const result = localRows.map(row => {
    if (!row || typeof row !== 'object' || !hasStringId(row)) return row;
    const r = row as Record<string, unknown>;
    if (r.__errorMessage) return row;
    const serverRow = serverById.get(r._id as string);
    if (!serverRow || rowDiffersFromServer(r, serverRow)) return row;

    if (r.__localState === 'modified') {
      changed = true;
      return { ...(serverRow as Record<string, unknown>), __localState: 'unchanged' } as T;
    }
    if (r.__localState !== undefined && r.__localState !== 'unchanged') return row;
    if (updatedAtOf(r) === updatedAtOf(serverRow)) return row;
    changed = true;
    return { ...r, __updatedAt: (serverRow as { __updatedAt: string }).__updatedAt } as T;
  });
  return changed ? result : localRows;
}

/**
 * Erkennt lokale Zeilen ohne `_id`, die inhaltlich exakt den Serverzeilen entsprechen. Dann
 * werden die lokalen Daten durch die Serverdaten (mit Ids) ersetzt.
 *
 * @param storageName - Storage-Key; nur monatsbezogene Ressourcen kommen in Frage.
 * @param localData - Lokale Rohdaten.
 * @param serverData - Serverseitige Rohdaten.
 * @returns `true`, wenn gleich viele Zeilen, lokal mindestens eine ohne Id, alle Serverzeilen mit
 *   Id und die Inhalte (ohne Metafelder) uebereinstimmen.
 */
export function shouldRepairMissingIds(storageName: TStorageData, localData: unknown, serverData: unknown): boolean {
  if (!resourceByStorageKey(storageName)) return false;

  const localRows = normalizeRows<Record<string, unknown>>(localData);
  const serverRows = normalizeRows<Record<string, unknown>>(serverData);

  if (localRows.length === 0 || localRows.length !== serverRows.length) return false;
  if (!localRows.some(row => !hasStringId(row))) return false;
  if (!serverRows.every(row => hasStringId(row))) return false;

  const localSignatures = localRows.map(serializeRowWithoutMeta).sort();
  const serverSignatures = serverRows.map(serializeRowWithoutMeta).sort();

  return localSignatures.every((signature, index) => signature === serverSignatures[index]);
}

/**
 * Aktualisiert lokale Zeilen ohne eigene ungesynchte Änderung (`__localState: 'unchanged'`, kein
 * `__errorMessage`), deren Inhalt vom Server abweicht, auf den Serverstand -- sicher ohne
 * Rückfrage, weil dieses Gerät an der Zeile selbst nichts offen hat (nur ein anderes Gerät kann sie
 * seit dem letzten Abgleich geändert haben). Zeilen mit eigener Änderung bleiben unberührt --
 * dafür greift die zählungsbasierte Konflikterkennung in `loadUserDaten.sync.ts`.
 *
 * @param localRows - Lokale Rohzeilen (Array wird nicht verändert).
 * @param serverRows - Serverseitige Rohzeilen.
 * @returns Neues Array; nur Zeilen mit tatsächlicher Abweichung werden ersetzt.
 */
export function healUnchangedRowsAgainstServer<T>(localRows: T[], serverRows: unknown[]): T[] {
  const serverById = new Map<string, unknown>();
  for (const row of serverRows) {
    if (hasStringId(row)) serverById.set((row as { _id: string })._id, row);
  }
  if (serverById.size === 0) return localRows;

  return localRows.map(row => {
    if (!row || typeof row !== 'object') return row;
    const r = row as Record<string, unknown>;
    if (r.__localState !== 'unchanged' || r.__errorMessage || !hasStringId(r)) return row;

    const serverRow = serverById.get(r._id as string);
    if (!serverRow || serializeRowWithoutMeta(r) === serializeRowWithoutMeta(serverRow)) return row;

    return { ...(serverRow as Record<string, unknown>), __localState: 'unchanged' } as T;
  });
}

/**
 * Zählt die bereits auf dem Server bekannten Zeilen (mit `_id`, ohne Pending-New/-Deleted)
 * je Monat. Monat 0 sammelt Zeilen ohne erkennbaren Monat.
 *
 * @param rows - Rohdaten der Ressource.
 * @param storageName - Storage-Key der Ressource (bestimmt die Monatsermittlung).
 * @returns Map Monat (1-12, 0 = unbekannt) -> Anzahl.
 */
export function countByMonth(rows: unknown, storageName: TStorageData): Map<number, number> {
  const normalized = normalizeRows(rows);
  const monthCount = new Map<number, number>();

  normalized.forEach(row => {
    if (!row || typeof row !== 'object') return;
    // Pending-Delete-Rows nicht mitzählen — sie existieren noch auf dem Server.
    if ((row as Record<string, unknown>).__localState === 'deleted') return;
    // Pending-New-Rows nicht mitzählen — sie existieren noch nicht auf dem Server und werden
    // nach dem Tabellen-Load automatisch nachgespeichert (`Rows.load` -> AutoSave).
    // Die `_id`-Prüfung darunter fängt zusätzlich Alt-Daten ohne `__localState` ab.
    if ((row as Record<string, unknown>).__localState === 'new') return;
    if (!hasStringId(row)) return;
    const m = resourceByStorageKey(storageName)?.monatOf(row) ?? -1;

    const bucket = m > 0 ? m : 0;
    monthCount.set(bucket, (monthCount.get(bucket) ?? 0) + 1);
  });

  return monthCount;
}

/** Zeilenweiser Unterschied einer Ressource in einem Monat (lokal gegen Server, per `_id`). */
export interface MonatsUnterschied {
  /** Lokal bekannte Zeilen (mit `_id`, ohne Pending-New/-Deleted). */
  lokal: number;
  /** Zeilen auf dem Server (mit `_id`). */
  server: number;
  /** Lokale Zeilen, deren `_id` der Server nicht kennt. */
  nurLokal: number;
  /** Serverzeilen, deren `_id` lokal fehlt (auch nicht als Pending-Delete). */
  nurServer: number;
  /** Lokal geaenderte oder geloeschte Zeilen, die der Server seit ihrem Basisstand anders hat. */
  geaendert: number;
}

/**
 * Vergleicht lokale und Serverzeilen je Monat anhand der `_id` -- nicht nur anhand der Anzahl, damit auch
 * "eine Zeile hier, eine andere dort" bei gleicher Anzahl auffällt. Lokale Pending-New-Zeilen (noch ohne Id)
 * und Pending-Deletes (Server kennt sie noch, der Nutzer hat sie bewusst gelöscht) zählen nicht als Unterschied --
 * außer der Server hat die Zeile seit ihrem Basisstand geändert (`serverHatZeileGeaendert`, auch für `modified`).
 * Monat 0 sammelt Zeilen ohne erkennbaren Monat.
 *
 * @param localData - Lokale Rohdaten der Ressource.
 * @param serverData - Serverseitige Rohdaten der Ressource.
 * @param storageName - Storage-Key der Ressource (bestimmt die Monatsermittlung).
 * @returns Nur Monate mit mindestens einem Unterschied (`nurLokal`, `nurServer` oder `geaendert`).
 */
export function diffByMonth(
  localData: unknown,
  serverData: unknown,
  storageName: TStorageData,
): Map<number, MonatsUnterschied> {
  const resource = resourceByStorageKey(storageName);
  const monthOf = (row: unknown): number => {
    const m = resource?.monatOf(row) ?? -1;
    return m > 0 ? m : 0;
  };
  const idOf = (row: unknown): string => (row as { _id: string })._id;

  const localRows = normalizeRows<unknown>(localData).filter(row => row && typeof row === 'object');
  const serverRows = normalizeRows<unknown>(serverData).filter(hasStringId);

  const localIds = new Set(localRows.filter(hasStringId).map(idOf));
  const serverIds = new Set(serverRows.map(idOf));
  const serverById = new Map(serverRows.map(row => [idOf(row), row] as const));

  const result = new Map<number, MonatsUnterschied>();
  const bucket = (month: number): MonatsUnterschied => {
    let entry = result.get(month);
    if (!entry) {
      entry = { lokal: 0, server: 0, nurLokal: 0, nurServer: 0, geaendert: 0 };
      result.set(month, entry);
    }
    return entry;
  };

  for (const row of localRows) {
    const state = (row as Record<string, unknown>).__localState;
    if (state === 'new' || !hasStringId(row)) continue;
    const serverRow = serverById.get(idOf(row));
    if (serverRow !== undefined && serverHatZeileGeaendert(row, serverRow)) bucket(monthOf(row)).geaendert += 1;
    if (state === 'deleted') continue;
    const entry = bucket(monthOf(row));
    entry.lokal += 1;
    if (!serverIds.has(idOf(row))) entry.nurLokal += 1;
  }

  for (const row of serverRows) {
    const entry = bucket(monthOf(row));
    entry.server += 1;
    if (!localIds.has(idOf(row))) entry.nurServer += 1;
  }

  for (const [month, entry] of result) {
    if (entry.nurLokal === 0 && entry.nurServer === 0 && entry.geaendert === 0) result.delete(month);
  }
  return result;
}

/**
 * Hängt die Server-Id an lokal neue Zeilen (`__localState: 'new'`, ohne `_id`), die der Server inhaltlich schon
 * hat -- typisch: der Server hat gespeichert, die Antwort ging verloren. Pro Serverzeile höchstens eine
 * lokale Zeile; Serverzeilen, deren Id lokal schon vorkommt, bleiben außen vor.
 *
 * @param localRows - Lokale Rohzeilen (Array wird nicht verändert).
 * @param serverRows - Serverseitige Rohzeilen.
 * @returns Neues Array; übernommene Zeilen tragen den Serverinhalt samt `_id` und `__localState: 'unchanged'`.
 */
export function adoptServerIdsForPendingNewRows<T>(localRows: T[], serverRows: unknown[]): T[] {
  const knownLocalIds = new Set(localRows.filter(hasStringId).map(row => (row as unknown as { _id: string })._id));
  const freeBySignature = new Map<string, unknown[]>();
  for (const row of serverRows) {
    if (!hasStringId(row) || knownLocalIds.has((row as { _id: string })._id)) continue;
    const signature = serializeRowWithoutMeta(row);
    const queue = freeBySignature.get(signature) ?? [];
    queue.push(row);
    freeBySignature.set(signature, queue);
  }
  if (freeBySignature.size === 0) return localRows;

  return localRows.map(row => {
    if (!row || typeof row !== 'object' || hasStringId(row)) return row;
    if ((row as Record<string, unknown>).__localState !== 'new') return row;
    const match = freeBySignature.get(serializeRowWithoutMeta(row))?.shift();
    if (!match) return row;
    return { ...(match as Record<string, unknown>), __localState: 'unchanged' } as T;
  });
}

/**
 * Prüft, ob eine Zeile zum Monat gehört.
 *
 * @param storageName - Storage-Key der Ressource.
 * @param row - Zeile.
 * @param month - Monat 1-12; 0 steht für Zeilen ohne erkennbaren Monat.
 * @returns `true` bei Treffer; `false` auch für unbekannte Storage-Keys oder leere Zeile.
 */
export function rowMatchesMonth(storageName: TStorageData, row: unknown, month: number): boolean {
  const resource = resourceByStorageKey(storageName);
  if (!resource || !row) return false;

  const m = resource.monatOf(row);
  return month === 0 ? m <= 0 : m === month;
}
