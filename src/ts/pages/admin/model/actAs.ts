import Storage, { type TStorageData } from '@/shared/lib/storage/Storage';
import { getStoredMonatJahr } from '@/shared/lib/date/dateStorage';
import { resourceDefs } from '@/shared/lib/ressource/resourceConfig';
import { invokeHook } from '@/shared/lib/feature';
import { laufenderAbgleich } from '@/shared/lib/autosave/abgleich';
import { cancelAllPending, warteAufRequests } from '@/shared/lib/autosave/autoSave';
import { hatUngespeichertes, sichereVorVerlassen } from '@/shared/lib/autosave/sichereVorVerlassen';
import type { CustomHTMLTableElement } from '@/types';
import { setActAsUser } from '../api/api';

/**
 * Entfernt die im Storage gehaltenen Daten des zuletzt geladenen Benutzers, damit beim Wechsel nichts vom vorherigen Benutzer stehen bleibt.
 */
export function clearLoadedUserResourceCache(): void {
  Storage.remove('VorgabenU');
  Storage.remove('VorgabenUOffen');
  for (const resource of resourceDefs()) Storage.remove(resource.storageKey as TStorageData);
  Storage.remove('datenBerechnung');
  Storage.remove('dataServer');
  // Ein noch nicht verbrauchter Vermerk liesse das Laden des neuen Benutzers lokale Daten ueberschreiben.
  Storage.remove('Jahreswechsel');
}

/** Verwirft Timer und Tabellenzeilen des bisherigen Benutzers: nichts davon darf unter dem neuen gesendet werden. */
function verwerfeStandImSpeicher(): void {
  cancelAllPending();
  for (const { tableId } of resourceDefs()) {
    document.querySelector<CustomHTMLTableElement>(`#${tableId}`)?.instance.rows.load([]);
  }
}

/**
 * Wechselt den Act-as-Benutzer: rettet vorher Ungespeichertes (Abbruch moeglich), leert den Ressourcen-Cache, lädt dessen Daten für den gespeicherten Monat/Jahr und springt auf `#start`.
 *
 * @param userId - Benutzer, in dessen Namen gearbeitet wird; `null` = eigener Account.
 * @param userName - Anzeigename des Benutzers für die Act-as-Anzeige.
 */
export async function loadUserDataForAdminSelection(userId: string | null, userName?: string): Promise<void> {
  if (hatUngespeichertes('benutzerwechsel') && !(await sichereVorVerlassen('benutzerwechsel'))) return;
  // Erst abwarten, was fuer den bisherigen Benutzer laeuft. Uebrige Ladevorgaenge verwerfen ihre Antwort selbst
  // (`merkeBenutzer` in `loadUserDaten`).
  await laufenderAbgleich();
  cancelAllPending();
  await warteAufRequests();

  // Die Knoepfe eines offenen Konflikts wirkten sonst mit dessen Serverstand auf den neuen Benutzer.
  invokeHook('session:discard-conflict');
  verwerfeStandImSpeicher();
  setActAsUser(userId, userName);
  clearLoadedUserResourceCache();

  const { monat, jahr } = getStoredMonatJahr();

  await invokeHook('session:load-month', monat, jahr);
  window.location.hash = '#start';
}

/**
 * Beendet Act-as und lädt wieder die eigenen Daten.
 */
export async function loadOwnUserData(): Promise<void> {
  await loadUserDataForAdminSelection(null);
}
