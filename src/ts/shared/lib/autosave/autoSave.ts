/**
 * AutoSave-Manager: speichert je Ressource nach Inaktivität.
 *
 * - Löschungen werden NICHT automatisch gesendet (nur beim manuellen Speichern)
 * - Neue/geänderte Zeilen werden nach der konfigurierten Inaktivitätszeit gespeichert
 * - Status per `AutoSaveBadge` (Tooltip zeigt Fehlermeldungen)
 * - Einstellungen (UserProfile) werden ebenfalls automatisch gespeichert
 */

import { publishEvent } from '@/shared/lib/events/appEvents';
import { onEvent } from '@/shared/lib/events/appEvents';
import type { CustomTable, CustomTableTypes, TableChanges } from '../../ui/custom-table/CustomTable';
import { getRowKey } from '../../ui/custom-table/CustomTable';
import type { IVorgabenU, TResourceKey, TSaveStatus } from '@/types';
import { profileApi } from '@/shared/api/apiService';
import normalizeResourceRows from '@/shared/lib/ressource/normalizeResourceRows';
import Storage from '../storage/Storage';
import { merkeBenutzer } from '../storage/benutzerStand';
import type { TStorageData } from '../storage/Storage';
import dayjs from '@/shared/lib/date/configDayjs';
import mergeVisibleResourceRows from '@/shared/lib/ressource/mergeVisibleResourceRows';
import { resourceDef, resourceKeys, storageKeyOf, tableIdOf } from '@/shared/lib/ressource/resourceConfig';
import { mapCreatedIdsByClientRequestId, mapCreatedIdsByContent, stableSerialize } from './changeTracking';
import { applyServerRowsToTable, collectRowErrorMatches, findTable, sendBulk } from './savePipeline';
import {
  buildRowLabel,
  markErrorRows,
  mitLoesungshinweis,
  markFetchErrorRows,
  markOverlapBlockedRows,
  showErrorDialog,
} from './errorHandling';
import { findOverlapBlockedRows } from './overlapGuard';
import type { BulkErrorEntry } from '@/shared/api/apiFetchHelper';
import { einstellungenOffenSeit, vergissOffeneEinstellungen } from '@/shared/lib/storage/offeneEinstellungen';
import { brauchtAbgleich, gleicheAb, merkeAbgleichOffen } from './abgleich';
import { istKonfliktOffen } from './konfliktStatus';

// ─── Konfiguration ───────────────────────────────────────

/** Auto-Save Verzögerung in Millisekunden (Standard: 10 Sekunden) */
let AUTO_SAVE_DELAY = 10000;

/** Auto-Save global aktiviert? */
let autoSaveEnabled = true;

/** online-Event Listener registriert? */
let onlineListenerRegistered = false;

// ─── Typen ───────────────────────────────────────────────

interface ResourceState {
  timer: ReturnType<typeof setTimeout> | null;
  status: TSaveStatus;
  lastSaved: number | null;
  lastError: string | null;
  queuedDuringSave: boolean;
  skipNextSavingSchedule: boolean;
  request: Promise<void> | null;
}

type StatusListener = (resource: TResourceKey, status: TSaveStatus, error?: string) => void;

// ─── State ───────────────────────────────────────────────

/** Zustand je Ressource; wird beim ersten Zugriff angelegt (Ressourcen kommen aus den angemeldeten Features). */
const resourceStates = new Map<TResourceKey, ResourceState>();

/**
 * Liefert den Zustand einer Ressource und legt ihn beim ersten Zugriff an.
 *
 * @param resource - Ressource.
 * @returns Veraenderbarer Zustand.
 */
function stateOf(resource: TResourceKey): ResourceState {
  let state = resourceStates.get(resource);
  if (!state) {
    state = {
      timer: null,
      status: 'idle',
      lastSaved: null,
      lastError: null,
      queuedDuringSave: false,
      skipNextSavingSchedule: false,
      request: null,
    };
    resourceStates.set(resource, state);
  }
  return state;
}

/**
 * Alle Ressourcen mit Zustand: Einstellungen plus die Ressourcen der angemeldeten Features.
 *
 * @returns Ressourcen-Schluessel.
 */
function alleRessourcen(): TResourceKey[] {
  return ['settings', ...resourceKeys()];
}

const statusListeners: StatusListener[] = [];

// ─── Hilfsfunktionen ─────────────────────────────────────

/**
 * Setzt den Status einer Ressource und benachrichtigt die Status-Listener.
 *
 * @param resource - Betroffene Ressource.
 * @param status - Neuer Status.
 * @param error - Fehlermeldung (nur bei `error`).
 */
function setStatus(resource: TResourceKey, status: TSaveStatus, error?: string): void {
  const state = stateOf(resource);
  state.status = status;
  if (status === 'saved') state.lastSaved = Date.now();
  if (status === 'error') state.lastError = error ?? 'Unbekannter Fehler';
  statusListeners.forEach(fn => fn(resource, status, status === 'error' ? (state.lastError ?? undefined) : undefined));
}

/**
 * Schreibt die sichtbaren Zeilen (mit dem Rest aus dem Storage gemergt) zurück in den localStorage.
 *
 * @param resource - Tabellen-Ressource.
 * @param table - Zugehörige Tabelle.
 */
function updateLocalStorage<T extends CustomTableTypes>(
  resource: Exclude<TResourceKey, 'settings'>,
  table: CustomTable<T>,
): void {
  const storageKey: TStorageData = storageKeyOf(resource);
  const mergedRows = mergeVisibleResourceRows(resource, table);
  Storage.set(storageKey, mergedRows);
}

// ─── Öffentliche API ─────────────────────────────────────

/**
 * Setzt die AutoSave-Verzögerung.
 *
 * @param ms - Verzögerung in Millisekunden.
 */
export function setAutoSaveDelay(ms: number): void {
  AUTO_SAVE_DELAY = ms;
}

/**
 * Aktuelle AutoSave-Verzögerung.
 *
 * @returns Verzögerung in Millisekunden.
 */
export function getAutoSaveDelay(): number {
  return AUTO_SAVE_DELAY;
}

/**
 * Aktiviert/deaktiviert AutoSave global.
 *
 * @param enabled - `true` = AutoSave aktiv.
 */
export function setAutoSaveEnabled(enabled: boolean): void {
  autoSaveEnabled = enabled;
  if (!enabled) cancelAllPending();
}

/**
 * Ist AutoSave aktiviert?
 *
 * @returns `true`, wenn AutoSave aktiv ist.
 */
export function isAutoSaveEnabled(): boolean {
  return autoSaveEnabled;
}

/**
 * Übernimmt `enabled`/`delay` aus dem Benutzerprofil in den Runtime-State. Genutzt beim App-Start
 * (`Einstellungen/index.ts`) und direkt nach dem Speichern der Einstellungen (`saveDaten.ts`), damit
 * eine Änderung sofort greift.
 *
 * @param settings - `autoSaveEnabled`/`autoSaveDelayMs` aus dem Profil; fehlende Felder bleiben unverändert.
 */
export function applyAutoSaveSettings(settings?: { autoSaveEnabled?: boolean; autoSaveDelayMs?: number }): void {
  if (settings?.autoSaveEnabled !== undefined) setAutoSaveEnabled(settings.autoSaveEnabled);
  if (settings?.autoSaveDelayMs !== undefined) setAutoSaveDelay(settings.autoSaveDelayMs);
}

/**
 * Status-Listener registrieren (z.B. für das Badge). Gibt die Unsubscribe-Funktion zurück.
 *
 * @param listener - Wird bei jeder Statusänderung mit Ressource, Status und Fehlermeldung aufgerufen.
 * @returns Funktion, die den Listener wieder abmeldet.
 */
export function onAutoSaveStatus(listener: StatusListener): () => void {
  statusListeners.push(listener);
  return () => {
    const idx = statusListeners.indexOf(listener);
    if (idx >= 0) statusListeners.splice(idx, 1);
  };
}

/**
 * Aktueller Zustand einer Ressource.
 *
 * @param resource - Ressource.
 * @returns Kopie des Zustands (Status, letzter Speicherzeitpunkt, letzter Fehler).
 */
export function getResourceStatus(resource: TResourceKey): ResourceState {
  return { ...stateOf(resource) };
}

/**
 * Bricht alle ausstehenden Timer ab. `resetStatus = false` lässt den Status stehen (flushAll: danach
 * setzt `saveResourceNow` direkt `saving`).
 *
 * @param resetStatus - `false` lässt den Status unverändert.
 */
export function cancelAllPending(resetStatus = true): void {
  for (const key of alleRessourcen()) {
    const state = stateOf(key);
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    state.queuedDuringSave = false;
    state.skipNextSavingSchedule = false;
    if (resetStatus && state.status !== 'idle' && state.status !== 'saving') {
      setStatus(key, 'idle');
    }
  }
}

/**
 * Wartet, bis kein Request einer Ressource mehr laeuft: seine Antwort schriebe sonst in den Stand danach (z. B. eines
 * anderen Benutzers). Vorher `cancelAllPending`, damit keiner nachfolgt.
 */
export async function warteAufRequests(): Promise<void> {
  const laufend = () => [...resourceStates.values()].flatMap(state => (state.request ? [state.request] : []));
  // Wiederholt: ein Aufrufer, der schon auf seinen Vorgaenger wartet, beginnt erst nach dessen Ende.
  for (let offen = laufend(); offen.length > 0; offen = laufend()) await Promise.allSettled(offen);
}

/**
 * Sendet sofort alle ausstehenden Änderungen inklusive Löschungen (manuelles Speichern).
 *
 * @returns Promise, das nach allen Speichervorgängen erfüllt wird (Fehler einzelner Ressourcen brechen nicht ab).
 */
export async function flushAll(): Promise<void> {
  cancelAllPending(false);
  const promises: Promise<void>[] = [];
  // Ressourcen ohne Vorgaenger zuerst: ihr Request steht dann schon, wenn die abhaengigen darauf warten.
  const keys = [...resourceKeys()].sort(
    (a, b) => Number(Boolean(resourceDef(a).nach)) - Number(Boolean(resourceDef(b).nach)),
  );
  for (const key of keys) {
    if (hasPendingResourceChanges(key, true)) {
      promises.push(saveResourceNow(key, true));
    } else if (stateOf(key).status === 'pending') {
      setStatus(key, 'idle');
    }
  }
  await Promise.allSettled(promises);
}

/**
 * Gibt es ungespeicherte Änderungen an der Tabelle der Ressource?
 *
 * @param resource - Tabellen-Ressource.
 * @param includeDeletes - Gelöschte Zeilen mitzählen.
 * @returns `true`, wenn es Neues, Geändertes (oder Gelöschtes) gibt.
 */
function hasPendingResourceChanges(resource: Exclude<TResourceKey, 'settings'>, includeDeletes = false): boolean {
  const table = findTable(tableIdOf(resource));
  if (!table) return false;
  const changes = table.rows.getChanges(includeDeletes);
  return changes.create.length > 0 || changes.update.length > 0 || changes.delete.length > 0;
}

/**
 * Offene Änderungen einer Tabellen-Ressource (externer Check).
 *
 * @param resource - Tabellen-Ressource.
 * @param includeDeletes - Gelöschte Zeilen mitzählen.
 * @returns `true`, wenn es ungespeicherte Änderungen gibt.
 */
export function hasPendingTableChanges(resource: Exclude<TResourceKey, 'settings'>, includeDeletes = false): boolean {
  return hasPendingResourceChanges(resource, includeDeletes);
}

/**
 * Sind irgendwo Loeschungen vorgemerkt? Die sendet nur das manuelle Speichern.
 *
 * @returns `true`, wenn mindestens eine Tabelle eine vorgemerkte Loeschung hat.
 */
export function hatVorgemerkteLoeschungen(): boolean {
  return resourceKeys().some(key => (findTable(tableIdOf(key))?.rows.getChanges(true).delete.length ?? 0) > 0);
}

/** Schreibt alle Tabellen mit offenen Aenderungen in den Storage, samt `__localState`. */
export function sichereTabellenLokal(): void {
  for (const key of resourceKeys()) {
    const table = findTable(tableIdOf(key));
    if (table && hasPendingResourceChanges(key, true)) updateLocalStorage(key, table);
  }
}

/** Gibt es etwas, das noch zum Server muss? */
function hatOffeneAenderungen(): boolean {
  return (
    resourceKeys().some(key => hasPendingResourceChanges(key, true)) ||
    stateOf('settings').status === 'pending' ||
    einstellungenOffenSeit() !== null
  );
}

/**
 * Gleicht nach einer Offline-Phase mit dem Server ab, bevor gesendet wird (`abgleich.ts`).
 *
 * @returns `true`, wenn gesendet werden darf.
 */
export function synchronisiereNachVerbinden(): Promise<boolean> {
  return gleicheAb(hatOffeneAenderungen, sichereTabellenLokal);
}

// ─── Event-Driven AutoSave ──────────────────────────────

/**
 * Registriert den AutoSave-Listener am Event-System; einmal beim App-Start, bevor Features Events feuern.
 */
export function initAutoSaveEventListener(): void {
  onEvent('data:changed', ({ resource }) => {
    if (resource === 'all') {
      for (const key of resourceKeys()) {
        scheduleAutoSave(key);
      }
    } else if (resource !== 'settings') {
      scheduleAutoSave(resource);
    }
  });
}

// ─── onChange-Handler (werden an CustomTable.onChange gebunden) ──

/**
 * Erstellt den `onChange`-Handler einer Ressource für `createCustomTable`. Publiziert `data:changed`,
 * worauf `initAutoSaveEventListener` reagiert. Offline landet die Aenderung zusaetzlich sofort im Storage, sonst
 * ginge sie beim Neuladen verloren.
 *
 * @param resource - Ressource der Tabelle.
 * @returns `onChange`-Handler; ohne aktives AutoSave wird nur gesichert, nicht gesendet.
 */
export function createOnChangeHandler<T extends CustomTableTypes>(
  resource: TResourceKey,
): (table: CustomTable<T>) => void {
  return table => {
    const zurueckgeholt = resource !== 'settings' && stehtImStorageAlsGeloescht(resource, table);
    if (resource !== 'settings' && (zurueckgeholt || !navigator.onLine)) updateLocalStorage(resource, table);
    if (!zurueckgeholt && !autoSaveEnabled) return;
    publishEvent('data:changed', { resource, action: 'update' });
  };
}

/**
 * Nach "Rückgängig" meldet die Tabelle nur `onChange`; im Storage steht die Zeile dann weiter als gelöscht.
 *
 * @param resource - Tabellen-Ressource.
 * @param table - Zugehörige Tabelle.
 * @returns `true`, wenn eine wieder aktive Zeile im Storage noch als gelöscht markiert ist.
 */
function stehtImStorageAlsGeloescht<T extends CustomTableTypes>(
  resource: Exclude<TResourceKey, 'settings'>,
  table: CustomTable<T> | undefined,
): boolean {
  const geloescht = new Set(
    normalizeResourceRows<{ _id?: string; __localState?: string }>(Storage.get(storageKeyOf(resource), { default: [] }))
      .filter(zeile => zeile.__localState === 'deleted')
      .map(zeile => zeile._id),
  );
  if (!geloescht.size) return false;
  return Boolean(table?.rows?.array.some(row => row._state !== 'deleted' && row._id && geloescht.has(row._id)));
}

/**
 * Merkt eine Ressource für AutoSave vor -- für Änderungen außerhalb der Tabelle.
 *
 * @param resource - Vorzumerkende Ressource.
 */
export function scheduleAutoSave(resource: TResourceKey): void {
  if (!autoSaveEnabled) return;

  const state = stateOf(resource);

  if (state.status === 'saving') {
    if (state.skipNextSavingSchedule) {
      state.skipNextSavingSchedule = false;
      return;
    }
    state.queuedDuringSave = true;
    return;
  }

  if (resource !== 'settings') {
    const table = findTable(tableIdOf(resource));
    if (table) {
      const changes = table.rows.getChanges(false);
      const hasCreateOrUpdate = changes.create.length > 0 || changes.update.length > 0;
      if (!hasCreateOrUpdate) {
        if (state.timer) {
          clearTimeout(state.timer);
          state.timer = null;
        }
        // localStorage immer abgleichen, auch ohne Backend-Aufruf: nach Undo-Delete fehlt die wiederhergestellte
        // 'unchanged'-Zeile sonst im Storage (ein AutoSave lief, während sie gelöscht war).
        updateLocalStorage(resource, table);
        setStatus(resource, 'idle');
        return;
      }
    }
  }

  if (state.timer) clearTimeout(state.timer);

  setStatus(resource, 'pending');

  if (!navigator.onLine) {
    registerOnlineRetry();
    return;
  }

  state.timer = setTimeout(() => {
    state.timer = null;
    void saveResourceNow(resource);
  }, AUTO_SAVE_DELAY);
}

// ─── Eigentliche Save-Logik ──────────────────────────────

/**
 * Speichert eine Ressource sofort, inklusive Löschungen (manuelles Speichern).
 *
 * @param resource - Zu speichernde Ressource.
 * @returns Promise, das nach dem Speichern erfüllt wird.
 */
export async function flushResource(resource: TResourceKey): Promise<void> {
  await saveResourceNow(resource, true);
}

/**
 * Einziger Weg zum Server: offline nur vormerken, nach einer Offline-Phase erst abgleichen, je Ressource nur ein
 * Request zur Zeit (Timer und `flushAll` schickten sonst dieselben Neuanlagen zweimal).
 *
 * @param resource - Zu speichernde Ressource.
 * @param includeDeletes - Löschungen mitsenden (nur manuelles Speichern).
 * @returns Promise, das nach Abschluss erfüllt wird; Fehler landen im Status.
 */
async function saveResourceNow(resource: TResourceKey, includeDeletes = false): Promise<void> {
  const state = stateOf(resource);

  if (!navigator.onLine) {
    setStatus(resource, 'pending');
    registerOnlineRetry();
    return;
  }

  // Bei offenem Konflikt sendet auch kein direkter `flushResource` (z. B. Zeitraum vor einem Einsatz).
  if (brauchtAbgleich() || istKonfliktOffen()) {
    if (!(await synchronisiereNachVerbinden())) {
      setStatus(resource, 'pending');
      // Bei offenem Konflikt nicht neu vormerken: geladen ist schon, es fehlt die Entscheidung des Benutzers.
      if (!istKonfliktOffen()) registerOnlineRetry();
      return;
    }
    // Das Laden kann neu eingeplant haben; gesendet wird jetzt.
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
  }

  const derselbeBenutzer = merkeBenutzer();
  const vorher = resource === 'settings' ? undefined : resourceDef(resource).nach;
  if (vorher) await sendeZuerst(vorher, includeDeletes);

  while (state.request) await state.request;
  if (!derselbeBenutzer()) return;
  // Während des Wartens kann die Verbindung weg oder ein Konflikt offen sein: dann von vorn durch die Sperre.
  if (!navigator.onLine || brauchtAbgleich() || istKonfliktOffen()) return saveResourceNow(resource, includeDeletes);

  state.request = sendeRessource(resource, includeDeletes).finally(() => {
    state.request = null;
  });
  await state.request;
}

/**
 * Wartet, bis die Ressource, auf die Zeilen verweisen, beim Server ist. Ein fehlgeschlagener oder zurueckgehaltener
 * Stand wird nicht erneut angestossen und haelt den Aufrufer nicht auf.
 *
 * @param resource - Ressource, die zuerst gesendet wird.
 * @param includeDeletes - Löschungen mitsenden.
 * @returns Promise, das nach deren Request erfüllt wird.
 */
async function sendeZuerst(resource: Exclude<TResourceKey, 'settings'>, includeDeletes: boolean): Promise<void> {
  const state = stateOf(resource);
  if (state.request) {
    await state.request;
    return;
  }
  if (state.status !== 'pending' || !hasPendingResourceChanges(resource, includeDeletes)) return;
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  await saveResourceNow(resource, includeDeletes);
}

/**
 * Sendet die anstehenden Änderungen einer Ressource und übernimmt die Antwort. Überlappung mit ungesyncter Löschung: `blocked`. Änderungen während des Requests (`queuedDuringSave`) löst ein Folgelauf aus.
 *
 * @param resource - Zu speichernde Ressource.
 * @param includeDeletes - Löschungen mitsenden (nur manuelles Speichern).
 * @returns Promise, das nach Abschluss erfüllt wird; Fehler landen im Status.
 */
async function sendeRessource(resource: TResourceKey, includeDeletes: boolean): Promise<void> {
  const state = stateOf(resource);

  if (resource === 'settings') {
    await saveSettingsNow();
    return;
  }

  const table = findTable(tableIdOf(resource));
  if (!table) return;

  // AutoSave sendet keine Löschungen. Überschneidet sich eine Neuanlage/Änderung mit einer noch nicht
  // synchronisierten Löschung derselben Ressource, lehnt der Server sie ab (BZ/EWT `ensureNoOverlap` sieht
  // den alten Datensatz). Daher: Ressource zurückhalten, betroffene Zeilen markieren und auf manuelles
  // Speichern verweisen (Delete+Create zusammen, der Server löscht zuerst -- `base.controller.ts`).
  if (!includeDeletes) {
    const blockedRows = findOverlapBlockedRows(resource, table);
    if (blockedRows.length > 0) {
      markOverlapBlockedRows(table, blockedRows);
      setStatus(resource, 'blocked');
      return;
    }
  }

  const changes: TableChanges<CustomTableTypes> = table.rows.getChanges(includeDeletes);

  if (changes.create.length === 0 && changes.update.length === 0 && changes.delete.length === 0) {
    setStatus(resource, 'idle');
    return;
  }

  // Row-Snapshot VOR dem Request legt fest, welche Zeilen zu diesem Lauf gehören. Was währenddessen neu
  // entsteht oder sich ändert, bleibt beim Commit unangetastet (AutoSave-Commit-Race) und wird über
  // `queuedDuringSave` im nächsten Lauf nachgeholt.
  const changeRows = table.rows.getChangeRows(includeDeletes);
  const includedRows = new Set([...changeRows.create, ...changeRows.update, ...changeRows.delete].map(getRowKey));

  // Gesendeter Zellenstand je Zeile: Der Server kennt nur diesen. Hat der Nutzer eine Zeile waehrend des
  // Requests weiter bearbeitet, darf weder der Commit sie als gespeichert markieren noch die Serverantwort
  // ihre Zellen ueberschreiben.
  const sentCells = new Map(
    [...changeRows.create, ...changeRows.update].map(row => [getRowKey(row), stableSerialize(row.cells)] as const),
  );

  setStatus(resource, 'saving');
  // Nach Abmelden oder Benutzerwechsel gehoert die Antwort niemandem mehr: nichts schreiben.
  const derselbeBenutzer = merkeBenutzer();

  const monat = Storage.get<number>('Monat', { check: true });
  const jahr = Storage.get<number>('Jahr', { check: true });

  try {
    const bulkResult = await sendBulk(resource, table, changes, monat, jahr);
    if (!derselbeBenutzer()) return setStatus(resource, 'idle');
    // Loesungsvorschlag je Fehlerklasse einmal hier anhaengen: Zeilen-Tooltip und Fehlerdialog zeigen ihn gleich.
    const result = { ...bulkResult, errors: bulkResult.errors.map(mitLoesungshinweis) };

    const createdIdsByClient = mapCreatedIdsByClientRequestId(changeRows.create, result.createdReferences ?? []);
    const createdIdsByIndex =
      createdIdsByClient.size > 0
        ? createdIdsByClient
        : mapCreatedIdsByContent(resource, changeRows.create, result?.created ?? []);
    // Index -> Zeilenschlüssel: der Commit darf nicht über die Position zuordnen (sortierte Anzeige).
    const createdIds = new Map(
      [...createdIdsByIndex].map(([idx, id]) => [getRowKey(changeRows.create[idx]), id] as const),
    );
    const rowErrorMatches = collectRowErrorMatches(
      changeRows.create,
      changeRows.update,
      changeRows.delete,
      result.errors,
    );
    const failedRows = new Set(rowErrorMatches.map(entry => getRowKey(entry.row)));

    const editedRows = new Set<string>();
    const editedIds = new Set<string>();
    for (const row of [...changeRows.create, ...changeRows.update]) {
      const key = getRowKey(row);
      if (failedRows.has(key) || stableSerialize(row.cells) === sentCells.get(key)) continue;
      editedRows.add(key);
      const id = createdIds.get(key) ?? row._id;
      if (id) editedIds.add(id);
    }

    if (includeDeletes) table.rows.commitChanges(createdIds, failedRows, includedRows, editedRows);
    else table.rows.commitAutoSave(createdIds, failedRows, includedRows, editedRows);

    applyServerRowsToTable(resource, table, result, editedIds);

    markErrorRows(table, rowErrorMatches, result.errors);

    // Fehler ohne Zeilennummer (keine clientRequestId/id): nur die Zeilen dieses Laufs als Fehler markieren,
    // nicht den ganzen Live-Zustand (AutoSave-Commit-Race).
    if (result.errors.length > 0 && rowErrorMatches.length === 0) {
      const uncommitted = [...changeRows.create, ...changeRows.update].filter(r => r._state !== 'unchanged');
      const msg = result.errors.map(e => e.message).join(' · ');
      uncommitted.forEach(row => {
        row._errorState = row._state === 'new' ? 'new' : 'modified';
        row._state = 'error';
        row._errorMessage = msg;
      });
      if (uncommitted.length > 0 && typeof table.drawRows === 'function') table.drawRows();
    }

    // Feature-Reaktion auf serverseitig geloeschte Zeilen (z. B. EWT: Verweise in EZ/EA loesen).
    if (includeDeletes && result.deleted.length > 0) resourceDef(resource).onDeleted?.(result.deleted);

    updateLocalStorage(resource, table);
    state.skipNextSavingSchedule = true;
    publishEvent('data:changed', { resource, action: 'update' });
    if (createdIds.size > 0) {
      // Gespeichert ist schon: ein Fehler im Nachlauf darf den Lauf nicht als gescheitert melden.
      try {
        resourceDef(resource).onCreated?.([...createdIds.values()]);
      } catch (err: unknown) {
        console.error(`Nachlauf nach Neuanlage (${resource}) fehlgeschlagen:`, err);
      }
    }

    const allDocs = [...(result?.created ?? []), ...(result?.updated ?? [])];
    const maxUpdatedAt = allDocs.reduce<string | null>((max, doc) => {
      const d = doc as { updatedAt?: string };
      if (!d.updatedAt) return max;
      return !max || d.updatedAt > max ? d.updatedAt : max;
    }, null);
    if (maxUpdatedAt) {
      const storageKey = storageKeyOf(resource);
      const currentData = Storage.get(storageKey, { check: true });
      Storage.setWithTimestamp(storageKey, currentData, dayjs(maxUpdatedAt).valueOf());
    }

    if (result.errors.length > 0) {
      const errorRows = table.rows.array.filter(r => r._state === 'error');
      showErrorDialog(
        resource,
        rowErrorMatches.length > 0
          ? rowErrorMatches.map(({ row, error }) => ({ ...error, label: buildRowLabel(row) }))
          : result.errors.map((error, i) => ({
              ...error,
              label: errorRows[i] ? buildRowLabel(errorRows[i]) : undefined,
            })),
      );
    }

    setStatus(resource, 'saved');
  } catch (err: unknown) {
    if (!derselbeBenutzer()) return setStatus(resource, 'idle');
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`AutoSave ${resource} fehlgeschlagen:`, msg);
    setStatus(resource, 'error', msg);

    markFetchErrorRows(table, changeRows, msg);
    updateLocalStorage(resource, table);

    const operation: BulkErrorEntry['operation'] =
      changes.create.length > 0 ? 'create' : changes.update.length > 0 ? 'update' : 'delete';
    const errorItems = table.rows.array
      .filter(r => r._state === 'error')
      .map(r => ({ operation, message: msg, label: buildRowLabel(r) }));
    showErrorDialog(resource, errorItems.length > 0 ? errorItems : [{ operation, message: msg }]);
  } finally {
    const hasQueuedChanges = state.queuedDuringSave;
    state.queuedDuringSave = false;
    if (hasQueuedChanges) {
      // Nach einem Wechsel stammt das Nachlaufende vom neuen Benutzer: dessen Loeschungen nie ungefragt senden.
      void saveResourceNow(resource, includeDeletes && derselbeBenutzer());
    }
  }
}

/**
 * Speichert das Benutzerprofil (`VorgabenU`) und übernimmt die Serverantwort.
 *
 * @returns Promise, das nach Abschluss erfüllt wird; Fehler landen im Status.
 */
async function saveSettingsNow(): Promise<void> {
  const state = stateOf('settings');

  if (!navigator.onLine) {
    setStatus('settings', 'pending');
    registerOnlineRetry();
    return;
  }

  setStatus('settings', 'saving');
  const derselbeBenutzer = merkeBenutzer();

  try {
    const vorgabenU = Storage.get<IVorgabenU>('VorgabenU', { check: true });
    const result = await profileApi.updateMyProfile(vorgabenU);
    if (!derselbeBenutzer()) return setStatus('settings', 'idle');
    if (result.updatedAt) {
      Storage.setWithTimestamp('VorgabenU', result.data, dayjs(result.updatedAt).valueOf());
    } else {
      Storage.set('VorgabenU', result.data);
    }
    vergissOffeneEinstellungen();
    setStatus('settings', 'saved');
  } catch (err: unknown) {
    if (!derselbeBenutzer()) return setStatus('settings', 'idle');
    const msg = err instanceof Error ? err.message : String(err);
    console.error('AutoSave Einstellungen fehlgeschlagen:', msg);
    // Kein Snackbar: `setStatus('error', msg)` treibt den Tooltip von `AutoSaveBadge` mit derselben
    // Meldung -- wie bei allen Ressourcen (Tabellen zusätzlich `showErrorDialog`).
    setStatus('settings', 'error', msg);
  } finally {
    const hasQueuedChanges = state.queuedDuringSave;
    state.queuedDuringSave = false;
    if (hasQueuedChanges) {
      void saveResourceNow('settings');
    }
  }
}

// ─── Online-Retry ────────────────────────────────────────

/**
 * Plant beim nächsten `online`-Event einen AutoSave für alle Ressourcen mit Status `pending` (einmalig registriert).
 * Vorher wird mit dem Server abgeglichen (`synchronisiereNachVerbinden`); scheitert das, bleibt alles `pending` und
 * der Listener wird fuer das naechste `online`-Event neu registriert.
 */
function registerOnlineRetry(): void {
  merkeAbgleichOffen();
  if (onlineListenerRegistered) return;
  onlineListenerRegistered = true;

  window.addEventListener(
    'online',
    async () => {
      onlineListenerRegistered = false;
      console.log('[AutoSave] Wieder online – starte ausstehende Saves');
      const offene = alleRessourcen().filter(key => stateOf(key).status === 'pending');
      if (offene.length === 0) return;

      if (!(await synchronisiereNachVerbinden())) {
        if (!istKonfliktOffen()) registerOnlineRetry();
        return;
      }
      for (const key of offene) scheduleAutoSave(key);
    },
    { once: true },
  );
}

/**
 * Markiert eine Ressource als gespeichert (externes Speichern, z.B. `saveDaten`).
 *
 * @param resource - Gespeicherte Ressource.
 */
export function markResourceSaved(resource: TResourceKey): void {
  setStatus(resource, 'saved');
}

/**
 * Setzt mehrere Ressourcen auf idle (nach manuellem Speichern).
 *
 * @param resources - Ressourcen, deren Timer und Status zurückgesetzt werden.
 */
export function markResourcesIdle(resources: TResourceKey[]): void {
  resources.forEach(resource => {
    const state = stateOf(resource);
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    setStatus(resource, 'idle');
  });
}

/**
 * Setzt alle Ressourcen auf idle (Hard-Reset nach manuellem Speichern).
 */
export function markAllResourcesIdle(): void {
  alleRessourcen().forEach(resource => setStatus(resource, 'idle'));
}
