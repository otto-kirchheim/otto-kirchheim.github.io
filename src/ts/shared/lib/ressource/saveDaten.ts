import Storage from '@/shared/lib/storage/Storage';
import buttonDisable from '@/shared/ui/button-loading/buttonDisable';
import clearLoading from '@/shared/ui/button-loading/clearLoading';
import setLoading from '@/shared/ui/button-loading/setLoading';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import type { IVorgabenU, TResourceKey } from '@/types';
import {
  applyAutoSaveSettings,
  flushAll,
  getResourceStatus,
  hasPendingTableChanges,
  hatVorgemerkteLoeschungen,
  isAutoSaveEnabled,
  markResourceSaved,
  scheduleAutoSave,
  sichereTabellenLokal,
  synchronisiereNachVerbinden,
} from '@/shared/lib/autosave/autoSave';
import { merkeAbgleichOffen } from '@/shared/lib/autosave/abgleich';
import { istKonfliktOffen } from '@/shared/lib/autosave/konfliktStatus';
import { profileApi } from '@/shared/api/apiService';
import dayjs from '@/shared/lib/date/configDayjs';
import { publishEvent } from '@/shared/lib/events/appEvents';
import { featureRegistry, invokeHook } from '@/shared/lib/feature';
import { resourceKeys } from './resourceConfig';
import { syncFeatureTabs } from '@/shared/lib/feature/syncFeatureTabs';
import {
  einstellungenOffenSeit,
  markiereEinstellungenOffen,
  vergissOffeneEinstellungen,
} from '@/shared/lib/storage/offeneEinstellungen';
import { merkeBenutzer } from '@/shared/lib/storage/benutzerStand';

/**
 * Vergleicht zwei Einstellungsstände per JSON-Serialisierung.
 *
 * @param previousData - Stand vor dem Sammeln aus dem Formular.
 * @param nextData - Neu gesammelter Stand.
 * @returns `true`, wenn sich die Einstellungen unterscheiden.
 */
function hasLocalSettingsChanges(previousData: IVorgabenU, nextData: IVorgabenU): boolean {
  return JSON.stringify(previousData) !== JSON.stringify(nextData);
}

/**
 * Vergleicht zwei Tab-Auswahlen unabhaengig von der Reihenfolge.
 *
 * @param previous - Auswahl vor dem Speichern.
 * @param next - Neue Auswahl.
 * @returns `true`, wenn beide dieselben Tabs enthalten (`undefined` gilt wie eine leere Liste).
 */
function sameTabs(previous: string[] | undefined, next: string[] | undefined): boolean {
  const a = [...(previous ?? [])].sort();
  const b = [...(next ?? [])].sort();
  return a.length === b.length && a.every((tab, index) => tab === b[index]);
}

/**
 * Ordnet einen Speichern-Button den Ressourcen zu, die er betrifft.
 *
 * @param buttonId - Id des Buttons (`meta.legacy.saveButtonId` eines Features oder `btnSaveEinstellungen`).
 * @returns Betroffene Ressourcen; bei unbekannter Id alle.
 */
function getButtonResources(buttonId: string): TResourceKey[] {
  if (buttonId === 'btnSaveEinstellungen') return ['settings'];

  const feature = featureRegistry.metas().find(meta => meta.legacy.saveButtonId === buttonId);
  if (feature) return feature.resources.map(resource => resource.key);

  return [...resourceKeys(), 'settings'];
}

/**
 * Passt die Feature-Tabs an die Tab-Auswahl an. Wechselt sie, rendert auch die Berechnung neu: sie blendet deaktivierte
 * Gruppen ohne Daten aus. Das Event loest keinen AutoSave aus (`settings`).
 *
 * @param previous - Einstellungen vor dem Speichern.
 * @param next - Neu gesammelte Einstellungen, `null` wenn das Sammeln scheiterte.
 */
async function zeigeTabs(previous: IVorgabenU, next: IVorgabenU | null): Promise<void> {
  await syncFeatureTabs((next ?? previous).Einstellungen?.aktivierteTabs);
  if (next && !sameTabs(previous.Einstellungen?.aktivierteTabs, next.Einstellungen?.aktivierteTabs)) {
    publishEvent('data:changed', { resource: 'settings', action: 'update' });
  }
}

/**
 * Offline: sichert die Tabellen in den Storage (die Einstellungen stehen dort schon) und merkt alles zum Senden vor.
 *
 * @param melden - `false`, wenn es nichts zu melden gibt (Einstellungen ungueltig, Fehlermeldung kam schon).
 */
function speichereLokal(melden: boolean): void {
  sichereTabellenLokal();
  merkeAbgleichOffen();
  for (const key of resourceKeys()) {
    if (hasPendingTableChanges(key)) scheduleAutoSave(key);
  }
  if (einstellungenOffenSeit() !== null) scheduleAutoSave('settings');
  if (!melden) return;

  // Ohne AutoSave sendet nichts von selbst, Loeschungen nie.
  const erneut = !isAutoSaveEnabled() || hatVorgemerkteLoeschungen();
  createSnackBar({
    message: erneut
      ? `Speichern<br/>Lokal gespeichert. Nach dem Verbinden bitte erneut speichern.`
      : `Speichern<br/>Lokal gespeichert, wird bei Verbindung gesendet.`,
    status: 'info',
    timeout: 4000,
    fixed: true,
  });
}

/**
 * Speichert Daten auf Knopfdruck: Tabellen-Änderungen per AutoSave-Flush, Einstellungen (Profil)
 * per API. Zeigt danach eine Erfolgs- bzw. Fehler-Snackbar; der Button ist währenddessen gesperrt.
 * Offline wird nur lokal gespeichert; nach einer Offline-Phase wird vor dem Senden abgeglichen. Ohne Button passiert
 * nichts.
 *
 * @param button - Der geklickte Speichern-Button (seine Id bestimmt die betroffenen Ressourcen), oder `null`.
 */
export default async function saveDaten(button: HTMLButtonElement | null): Promise<void> {
  if (button === null) return;

  setLoading(button.id);
  buttonDisable(true);
  // Bei offenem Konflikt bleiben die Knoepfe gesperrt, bis der Benutzer gewaehlt hat.
  let gesperrtLassen = false;
  const derselbeBenutzer = merkeBenutzer();

  try {
    const previousUserData = Storage.get<IVorgabenU>('VorgabenU', { check: true });
    const standVorEingabe = Storage.getTimestamp('VorgabenU');
    const buttonResources = getButtonResources(button.id);
    const settingsOnlyButton = buttonResources.length === 1 && buttonResources[0] === 'settings';

    // 1. Einstellungen aus dem Formular sammeln – entkoppelt vom Tabellen-Flush:
    //    Ein Validierungsfehler (saveEinstellungen zeigt bereits eine feldgenaue Snackbar)
    //    darf das Speichern der Tabellendaten nicht blockieren.
    let userData: IVorgabenU | null = null;
    try {
      userData = invokeHook('pre-save:settings') ?? null;
      if (!userData) throw new Error('pre-save:settings hook not registered');
      Storage.set('VorgabenU', userData);
      applyAutoSaveSettings(userData.Einstellungen);
    } catch (err: unknown) {
      console.error('Einstellungen sammeln fehlgeschlagen:', err instanceof Error ? err.message : String(err));
    }

    // Der Merker ueberlebt Fehler und Neuladen. Der Vergleich allein reicht nicht: nach einem fehlgeschlagenen
    // Versuch oder einem Voreinstellungs-Dialog stehen die neuen Werte schon im Storage.
    if (userData && hasLocalSettingsChanges(previousUserData, userData)) markiereEinstellungenOffen(standVorEingabe);
    // Ohne Aenderung bleibt der Zeitstempel, sonst gaelte der lokale Stand als neuer als der des Servers.
    else if (userData && standVorEingabe) Storage.setWithTimestamp('VorgabenU', userData, standVorEingabe);

    if (!navigator.onLine) {
      speichereLokal(!(settingsOnlyButton && userData === null));
      await zeigeTabs(previousUserData, userData);
      return;
    }

    // Nach einer Offline-Phase erst abgleichen.
    if (!(await synchronisiereNachVerbinden())) {
      gesperrtLassen = istKonfliktOffen();
      createSnackBar({
        message: gesperrtLassen
          ? `Speichern<br/>Bitte zuerst die Unterschiede auflösen.`
          : `Speichern<br/>Abgleich mit dem Server fehlgeschlagen. Die Änderungen sind lokal gespeichert.`,
        status: 'warning',
        timeout: 4000,
        fixed: true,
      });
      return;
    }
    // Das Laden gibt die Knoepfe frei und kann das Profil ersetzt haben.
    buttonDisable(true);
    if (userData) userData = Storage.get<IVorgabenU>('VorgabenU', { check: true });

    const settingsStatus = getResourceStatus('settings').status;
    const settingsNeedsSync =
      userData !== null &&
      (einstellungenOffenSeit() !== null ||
        button.id === 'btnSaveEinstellungen' ||
        settingsStatus === 'pending' ||
        settingsStatus === 'error');
    const shouldMarkSavedAfterFlush: Partial<Record<TResourceKey, boolean>> = { settings: settingsNeedsSync };
    for (const key of resourceKeys()) {
      shouldMarkSavedAfterFlush[key] = buttonResources.includes(key) && hasPendingTableChanges(key, true);
    }
    // 2. Alle ausstehenden Tabellen-Änderungen sofort senden – auch bei Einstellungs-Fehler
    await flushAll();
    // Abgemeldet oder Benutzer gewechselt: das gesammelte Profil gehoert dem vorherigen.
    if (!derselbeBenutzer()) return;

    // Bei Race-Condition: Falls ein Ressourcen-Status nach dem Flush schon wieder auf idle
    // gesetzt wurde, obwohl vorher Änderungen vorhanden waren, saved nachholen.
    for (const resource of buttonResources) {
      if (!shouldMarkSavedAfterFlush[resource]) continue;
      if (resource !== 'settings' && getResourceStatus(resource).status === 'idle') {
        markResourceSaved(resource);
      }
    }

    // 2b. Tab-Inhalt von Bereitschaft/EWT/Neben live an aktivierteTabs anpassen — erst jetzt, da die
    //     Tabellen-Daten durch flushAll() (oben) bereits geflusht sind (sonst würde ein Unmount die
    //     betroffene Tabelle aus dem DOM entfernen, bevor ihre Änderungen gesendet wurden).
    await zeigeTabs(previousUserData, userData);
    if (!derselbeBenutzer()) return;

    // 3. Profil nur bei Änderungen speichern
    const profileResult = settingsNeedsSync && userData ? await profileApi.updateMyProfile(userData) : null;

    if (!derselbeBenutzer()) return;

    // 4. Server-normalisierte Profilwerte zurück in den lokalen Zustand übernehmen.
    if (profileResult?.updatedAt) {
      Storage.setWithTimestamp('VorgabenU', profileResult.data, dayjs(profileResult.updatedAt).valueOf());
    } else if (profileResult?.data) {
      Storage.set('VorgabenU', profileResult.data);
    }

    if (profileResult) vergissOffeneEinstellungen();

    // 5. Settings-Resource als gespeichert markieren, sobald sie explizit synchronisiert wurde.
    if (settingsNeedsSync) markResourceSaved('settings');

    // 6. Erfolgsmeldung unterdrücken nur, wenn der Button ausschließlich Einstellungen betrifft
    //    UND diese fehlgeschlagen sind. Bei Tabellen-Buttons wäre sonst die feldgenaue
    //    Fehler-Snackbar aus saveEinstellungen die einzige Rückmeldung, obwohl die angeforderten
    //    Tabellendaten erfolgreich gespeichert wurden.
    if (!(settingsOnlyButton && userData === null)) {
      createSnackBar({
        message: `Speichern<br/>Daten gespeichert`,
        status: 'success',
        timeout: 3000,
        fixed: true,
      });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Speichern fehlgeschlagen:', msg);
    createSnackBar({
      message: `Speichern<br/>Es ist ein Fehler aufgetreten: ${msg}`,
      status: 'error',
      timeout: 3000,
      fixed: true,
    });
  } finally {
    clearLoading(button.id);
    if (!gesperrtLassen) buttonDisable(false);
  }
}
