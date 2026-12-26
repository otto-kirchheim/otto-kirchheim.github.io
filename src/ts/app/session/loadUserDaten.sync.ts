import type { UserDatenServer } from '@/types';
import { default as Storage } from '@/shared/lib/storage/Storage';
import dayjs from '@/shared/lib/date/configDayjs';
import type { LoadedYearData } from '@/shared/api/apiService';
import type { TStorageData } from '@/shared/lib/storage/Storage';
import {
  adoptServerIdsForPendingNewRows,
  backfillBaselines,
  diffByMonth,
  healUnchangedRowsAgainstServer,
  rowDiffersFromServer,
  normalizeRows,
  shouldRepairMissingIds,
} from './loadUserDaten.helpers';
import { einstellungenOffenSeit, vergissOffeneEinstellungen } from '@/shared/lib/storage/offeneEinstellungen';
import { hasPendingLocalChanges } from '@/shared/lib/ressource/metaFields';
import { type ResourceKind, resourceByStorageKey, resourceDefs } from '@/shared/lib/ressource/resourceConfig';

export interface UnterschiedNachMonat {
  beschreibung: string;
  monat: number;
  lokal: number;
  server: number;
  /** Lokale Zeilen, die der Server nicht kennt. */
  nurLokal: number;
  /** Serverzeilen, die lokal fehlen. */
  nurServer: number;
  /** Lokal geaenderte/geloeschte Zeilen, die der Server seit ihrem Basisstand geaendert hat. */
  geaendert: number;
}

/** Bezeichnung des Profils in Meldungen; es hat im Gegensatz zu den Ressourcen keine Zeilen und Monate. */
export const PROFIL_BESCHREIBUNG = 'Persönliche Daten';

interface SyncLoadedYearResourcesParams {
  vorgabenU: LoadedYearData['vorgabenU'];
  /** Serverdaten je Ressource der angemeldeten Features (`meta.resources`). */
  resources: Partial<Record<ResourceKind, unknown>>;
  serverTimestamps: LoadedYearData['timestamps'];
  isJahreswechsel?: boolean;
}

interface SyncLoadedYearResourcesResult {
  vorgabenU: LoadedYearData['vorgabenU'];
  /** Abgeglichene Zeilen je Ressource der angemeldeten Features. */
  rows: Partial<Record<ResourceKind, unknown[]>>;
  dataServer: Partial<UserDatenServer>;
  vorhanden: UnterschiedNachMonat[];
}

/**
 * Gleicht die vom Server geladenen Jahresdaten je Ressource mit dem lokalen Storage ab:
 * Serverdaten ersetzen lokale, wenn diese fehlen, älter sind oder nur Ids nachzutragen sind
 * und keine ungesyncten Änderungen vorliegen; sonst bleiben die lokalen Daten. Weichen bei
 * monatsbezogenen Ressourcen die Zeilen (per `_id`) ab, werden die Unterschiede je Monat gesammelt.
 * Bei Jahreswechsel gehören lokale Daten zum Vorjahr, dann gewinnt immer der Server.
 *
 * @param params - Serverdaten je Ressource, Server-Zeitstempel und Jahreswechsel-Flag.
 * @returns Abgeglichene Ressourcen, Serverstand der Konflikt-Ressourcen (`dataServer`) und die
 *   Unterschiede je Monat (`vorhanden`; leer = kein Konflikt).
 */
export function syncLoadedYearResources({
  vorgabenU,
  resources,
  serverTimestamps,
  isJahreswechsel,
}: SyncLoadedYearResourcesParams): SyncLoadedYearResourcesResult {
  const vorhanden: UnterschiedNachMonat[] = [];
  // Immer frisch starten: Konflikte werden je Load aus aktuellen Server- und Lokaldaten berechnet,
  // Altdaten eines vorigen Jahres-Loads dürfen nicht durchsickern.
  const dataServer: Partial<UserDatenServer> = {};

  /**
   * Gleicht eine Ressource ab und liefert die zu verwendenden Daten; sammelt Konflikte in
   * `vorhanden`/`dataServer`.
   *
   * @typeParam T - Datentyp der Ressource.
   * @param storageName - Storage-Key.
   * @param serverData - Serverdaten.
   * @param serverTimestamp - Server-Zeitstempel in ms; 0 = unbekannt.
   * @param beschreibung - Anzeigename für die Konfliktmeldung.
   * @returns Serverdaten oder lokale Daten.
   */
  const syncResource = <T>(
    storageName: TStorageData,
    serverData: T,
    serverTimestamp: number,
    beschreibung: string,
  ): T => {
    // Bei Jahreswechsel: lokale Daten gehören zum alten Jahr → Server direkt übernehmen
    if (isJahreswechsel) {
      Storage.setWithTimestamp(storageName, serverData, serverTimestamp);
      return serverData;
    }

    const localTs = Storage.getTimestamp(storageName);
    let localData = Storage.check(storageName) ? Storage.get<unknown>(storageName, { default: serverData }) : undefined;

    const serverIsNewer = localTs === 0 || serverTimestamp > localTs;

    if (serverIsNewer || shouldRepairMissingIds(storageName, localData, serverData)) {
      // Ungesyncte lokale Änderungen (__localState, __errorMessage) nicht überschreiben —
      // Conflict-Review greift über countByMonth, das pending-deleted Rows exkludiert.
      const localRows = localData !== undefined ? normalizeRows<unknown>(localData) : [];
      if (!hasPendingLocalChanges(localRows)) {
        Storage.setWithTimestamp(storageName, serverData, serverTimestamp);
        return serverData;
      }
    }

    // Ab hier bleiben die lokalen Daten als Array bestehen (ungesynchte Änderungen irgendwo in der
    // Ressource, oder der Server ist nicht neuer). Das betrifft aber nicht automatisch JEDE Zeile: Zeilen ohne eigene
    // Änderung (__localState: 'unchanged') können trotzdem veraltet sein, wenn ein ANDERES Gerät sie inzwischen
    // geändert hat -- auch dann, wenn dieses Gerät danach eine andere Zeile gespeichert hat und die Zeitstempel
    // wieder übereinstimmen. Das erkennt der Zeilen-Id-Vergleich unten nicht. Die heilen wir hier risikofrei ohne
    // Rückfrage: dieses Gerät hat an genau dieser Zeile nichts offen. Zeilen mit eigener Änderung bleiben unberührt
    // und fallen ggf. unten in die Konflikterkennung.
    if (localData !== undefined && resourceByStorageKey(storageName)) {
      const lokaleRows = normalizeRows<unknown>(localData);
      const healedRows = healUnchangedRowsAgainstServer(lokaleRows, normalizeRows<unknown>(serverData));
      if (healedRows.some((row, index) => row !== lokaleRows[index])) {
        localData = healedRows as T;
        Storage.set(storageName, healedRows);
      }
    }

    if (localData !== undefined && resourceByStorageKey(storageName)) {
      // Lokal neue Zeilen, die der Server schon hat (Antwort ging verloren), bekommen die Server-Id statt
      // als Unterschied zu gelten.
      const localRows = normalizeRows<unknown>(localData);
      const adopted = adoptServerIdsForPendingNewRows(localRows, normalizeRows<unknown>(serverData));
      if (adopted.some((row, index) => row !== localRows[index])) {
        localData = adopted as T;
        Storage.set(storageName, adopted);
      }

      // Altbestand ohne Basisstand (`__updatedAt`): bei inhaltsgleichen, unveraenderten Zeilen vom Server nachtragen,
      // damit eine spaetere lokale Aenderung gegen eine Aenderung auf dem Server abgeglichen werden kann.
      const lokaleZeilen = normalizeRows<unknown>(localData);
      const mitBasisstand = backfillBaselines(lokaleZeilen, normalizeRows<unknown>(serverData));
      if (mitBasisstand !== lokaleZeilen) {
        localData = mitBasisstand as T;
        Storage.set(storageName, mitBasisstand);
      }

      // Zeilenweise per `_id`, nicht per Anzahl: auch "eine andere Zeile bei gleicher Anzahl" ist ein Unterschied.
      const unterschiede = diffByMonth(localData, serverData, storageName);
      if (unterschiede.size > 0) {
        for (const [monat, unterschied] of unterschiede) {
          vorhanden.push({ beschreibung, monat, ...unterschied });
        }
        const resource = resourceByStorageKey(storageName);
        if (resource) (dataServer as Record<string, unknown>)[resource.key] = serverData;
      }
    }

    return (localData as T | undefined) ?? serverData;
  };

  /**
   * Profil: Offene Änderungen bleiben lokal, auch beim Jahreswechsel (das Profil hängt an keinem Jahr). Hat sich der
   * Server seit dem Stand davor ebenfalls geändert, entscheidet der Benutzer.
   */
  const syncVorgabenU = (): LoadedYearData['vorgabenU'] => {
    const serverTimestamp = serverTimestamps.VorgabenU ? dayjs(serverTimestamps.VorgabenU).valueOf() : 0;
    const offenSeit = einstellungenOffenSeit();
    if (offenSeit !== null && Storage.check('VorgabenU')) {
      const lokal = Storage.get<LoadedYearData['vorgabenU']>('VorgabenU', true);
      if (rowDiffersFromServer(lokal, vorgabenU)) {
        if (serverTimestamp > offenSeit) {
          const ohneZeilen = { lokal: 0, server: 0, nurLokal: 0, nurServer: 0, geaendert: 0 };
          vorhanden.push({ beschreibung: PROFIL_BESCHREIBUNG, monat: 0, ...ohneZeilen });
          dataServer.vorgabenU = vorgabenU;
        }
        return lokal;
      }
    }
    vergissOffeneEinstellungen();
    return syncResource('VorgabenU', vorgabenU, serverTimestamp, PROFIL_BESCHREIBUNG);
  };
  const syncedVorgabenU = syncVorgabenU();

  const rows: Partial<Record<ResourceKind, unknown[]>> = {};
  for (const resource of resourceDefs()) {
    const timestamp = (serverTimestamps as unknown as Record<string, string | null | undefined>)[resource.storageKey];
    const synced = syncResource(
      resource.storageKey as TStorageData,
      resources[resource.key],
      timestamp ? dayjs(timestamp).valueOf() : 0,
      resource.beschreibung,
    );
    rows[resource.key] = normalizeRows<unknown>(synced);
  }

  return {
    vorgabenU: syncedVorgabenU,
    rows,
    dataServer,
    vorhanden,
  };
}
