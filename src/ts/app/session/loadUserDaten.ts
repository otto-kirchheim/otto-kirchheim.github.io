import overwriteUserDaten from './overwriteUserDaten';
import { aktualisiereBerechnung } from '@/pages/berechnung';
import generateTableBerechnung from '@/pages/berechnung/generateTableBerechnung';
import { generateEingabeMaskeEinstellungen } from '@/pages/einstellungen/model';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import type { CustomHTMLTableElement } from '@/types';
import { isRowInMonat, resourceDefs } from '@/shared/lib/ressource/resourceConfig';
import {
  cancelAllPending,
  flushAll,
  flushResource,
  isAutoSaveEnabled,
  markResourcesIdle,
  scheduleAutoSave,
  setAutoSaveEnabled,
} from '@/shared/lib/autosave/autoSave';
import { ladenErledigt } from '@/shared/lib/autosave/abgleich';
import { einstellungenOffenSeit } from '@/shared/lib/storage/offeneEinstellungen';
import { merkeBenutzer } from '@/shared/lib/storage/benutzerStand';
import { setKonfliktOffen } from '@/shared/lib/autosave/konfliktStatus';
import { default as Storage } from '@/shared/lib/storage/Storage';
import { default as buttonDisable } from '@/shared/ui/button-loading/buttonDisable';
import { default as clearLoading } from '@/shared/ui/button-loading/clearLoading';
import { default as updateTabVisibility } from '@/shared/model/navigation/updateTabVisibility';
import { setNavigationSichtbar } from '@/shared/model/navigation/navigationVisibleStore';
import { syncFeatureTabs } from '@/shared/lib/feature/syncFeatureTabs';
import { warmeFormularCaches } from '@/shared/lib/pdf/warmeFormularCaches';
import { type LoadedYearData, loadAllYearData } from '@/shared/api/apiService';
import { hideConflictReviewBanner, showConflictReviewBanner } from '@/features/auth/ui';
import { isSessionErrorMessage } from './loadUserDaten.helpers';
import {
  applyConflictToTables,
  buildReviewResources,
  buildUnterschiedeMessage,
  createChangedMonthsByStorage,
  groupUnterschiedeByResource,
} from './loadUserDaten.conflict';
import { syncLoadedYearResources } from './loadUserDaten.sync';

/**
 * AutoSave-Stand vor der Sperre durch einen offenen Konfliktdialog; `null` ohne Sperre. `Rows.load()` meldet offene
 * (`new`/`modified`) Zeilen an AutoSave -- ohne Sperre wuerde die lokale Fassung nach der Verzoegerung den Server
 * ueberschreiben, bevor der Nutzer im Dialog gewaehlt hat.
 */
let autoSaveVorKonflikt: boolean | null = null;

/** Offene Meldung "Unterschiede erkannt"; ihre Knoepfe wirken auf den Stand, mit dem sie erzeugt wurde. */
let konfliktHinweis: { Close: () => void } | undefined;

/** Sperrt AutoSave und merkt sich den vorherigen Stand (eine bestehende Sperre bleibt unveraendert). */
function sperreAutoSave(): void {
  autoSaveVorKonflikt ??= isAutoSaveEnabled();
  setAutoSaveEnabled(false);
  setKonfliktOffen(true);
}

/** Stellt den AutoSave-Stand vor der Sperre wieder her (nicht pauschal `true`: der Nutzer kann AutoSave abgeschaltet haben). */
function gibAutoSaveFrei(): void {
  setKonfliktOffen(false);
  if (autoSaveVorKonflikt === null) return;
  const vorher = autoSaveVorKonflikt;
  autoSaveVorKonflikt = null;
  setAutoSaveEnabled(vorher);
}

/**
 * Raeumt Meldung, Banner und Sperre eines offenen Konflikts weg. Ihre Knoepfe wirken auf den Stand, mit dem sie
 * erzeugt wurden: nach Abmelden, Benutzerwechsel oder neuem Laden duerfen sie nicht mehr bedienbar sein.
 */
export function verwerfeKonflikt(): void {
  const bannerMount = document.getElementById('conflictReviewBannerMount');
  if (bannerMount?.hasChildNodes()) {
    hideConflictReviewBanner(bannerMount);
    buttonDisable(false);
  }
  if (konfliktHinweis) {
    konfliktHinweis.Close();
    konfliktHinweis = undefined;
    Storage.remove('dataServer');
  }
  gibAutoSaveFrei();
}

/**
 * Laedt die Jahresdaten vom Server, gleicht sie mit dem lokalen Stand ab und befuellt Tabellen,
 * Berechnung, Einstellungen und Tab-Sichtbarkeit. Bei Unterschieden zeigt eine Snackbar drei
 * Wege: Serverdaten uebernehmen, lokale behalten oder vergleichen und manuell speichern
 * (AutoSave pausiert, Review-Banner). Ladefehler werden gemeldet, Session-Fehler still beendet.
 *
 * @param monat - Angezeigter Monat (1-12); bestimmt die Tabellenfilter.
 * @param jahr - Zu ladendes Jahr; N gilt ab 2024, EA ab 2025.
 * @returns `false`, wenn die Serverdaten nicht geladen werden konnten (kein Abgleich erfolgt), sonst `true` -- auch
 *   wenn die Antwort nach Abmelden oder Benutzerwechsel verworfen wurde.
 */
export default async function loadUserDaten(monat: number, jahr: number): Promise<boolean> {
  let userData: LoadedYearData | undefined;
  const derselbeBenutzer = merkeBenutzer();

  try {
    userData = await loadAllYearData(jahr);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('Server nicht Erreichbar') || isSessionErrorMessage(message)) return false;

    console.error(err);
    createSnackBar({
      message: `Server <br/>Keine Verbindung zum Server oder Serverfehler.`,
      status: 'error',
      timeout: 3000,
      fixed: true,
    });
    return false;
  } finally {
    clearLoading('btnAuswaehlen');
  }

  // Antwort fuer einen inzwischen abgemeldeten oder gewechselten Benutzer: nichts davon speichern oder anzeigen.
  if (!derselbeBenutzer()) return true;

  // Vor allem, was unten AutoSave anstoesst: sonst verlangt das Senden einen zweiten Abgleich.
  ladenErledigt();

  // Ein offener Konflikt eines frueheren Ladens endet erst mit neuen Daten: scheitert das Laden, bleiben Meldung,
  // Banner und Sperre stehen. Die alte Meldung darf danach nicht mehr bedienbar sein (sie kennt z. B. das alte Jahr).
  verwerfeKonflikt();

  console.log('Daten geladen: ', userData);
  const { datenGeld, timestamps: serverTimestamps } = userData;
  const { vorgabenU: serverVorgabenU } = userData;

  // Jahreswechsel-Flag auslesen und zurücksetzen
  const isJahreswechsel = Storage.check('Jahreswechsel') && Storage.get<boolean>('Jahreswechsel', { default: false });
  if (isJahreswechsel) Storage.remove('Jahreswechsel');

  const synced = syncLoadedYearResources({
    vorgabenU: serverVorgabenU,
    resources: Object.fromEntries(resourceDefs().map(resource => [resource.key, userData[resource.key]])),
    serverTimestamps,
    isJahreswechsel,
  });

  const { vorgabenU, rows } = synced;
  const rowsOf = <T>(key: keyof typeof rows): T[] => (rows[key] ?? []) as T[];
  const { vorhanden } = synced;
  const dataServer = synced.dataServer;

  /**
   * Zeigt das Review-Banner im Mount-Punkt `#conflictReviewBannerMount`; ohne Mount wirkungslos.
   *
   * @param resources - Betroffene Ressourcen mit Monaten.
   * @param onSave - Wird beim Klick auf "Uebernehmen" ausgefuehrt.
   */
  const showReviewBanner = (resources: { name: string; months: number[] }[], onSave: () => Promise<void>): void => {
    const mount = document.getElementById('conflictReviewBannerMount');
    if (!mount) return;
    showConflictReviewBanner(mount, resources, onSave);
  };

  /** Sendet den lokalen Stand; `flushAll` erfasst nur Tabellen, das Profil braucht bei Konflikt einen eigenen Aufruf. */
  const speichereLokaleDaten = async (): Promise<void> => {
    await flushAll();
    if (dataServer.vorgabenU || einstellungenOffenSeit() !== null) await flushResource('settings');
  };

  const willkommen = document.querySelector<HTMLHeadingElement>('#Willkommen');
  if (willkommen) {
    willkommen.textContent = `Hallo, ${vorgabenU.Pers.Vorname}.`;
  }

  Storage.set('VorgabenGeld', datenGeld);

  const datenBerechnung = await aktualisiereBerechnung(
    Object.fromEntries(resourceDefs().map(resource => [resource.key, rowsOf<unknown>(resource.key)])),
  );

  // Der Lazy-Teil der Berechnung kann laenger dauern als ein Wechsel.
  if (!derselbeBenutzer()) return true;

  if (vorhanden.length > 0) {
    sperreAutoSave();
    if (Object.keys(dataServer).length > 0) console.log('Unterschiede Server - Client', dataServer);
    Storage.set('dataServer', dataServer);

    const changedMonthsByStorage = createChangedMonthsByStorage(vorhanden);
    const grouped = groupUnterschiedeByResource(vorhanden);
    const message = buildUnterschiedeMessage(grouped);

    konfliktHinweis = createSnackBar({
      message,
      status: 'info',
      dismissible: false,
      timeout: false,
      fixed: true,
      actions: [
        {
          text: 'Serverdaten übernehmen & speichern',
          /** Ersetzt lokale Daten durch die Serverdaten (`overwriteUserDaten`) und gibt die Bedienung frei. */
          function: async () => {
            gibAutoSaveFrei();
            await overwriteUserDaten();
            // Ein waehrend des Konflikts zurueckgehaltenes Speichern ist erledigt; offene Einstellungen, die der
            // Server-Stand nicht ersetzt hat, gehen jetzt raus.
            markResourcesIdle(['settings']);
            if (einstellungenOffenSeit() !== null) scheduleAutoSave('settings');
            clearLoading('btnAuswaehlen');
            buttonDisable(false);
          },
          dismiss: true,
          class: ['u-min-w-120'],
        },
        {
          text: 'Lokale Daten behalten & speichern',
          /** Markiert die lokalen Zeilen der abweichenden Monate für AutoSave und speichert sofort (`flushAll`). */
          function: async () => {
            // Zuerst Server-only-Rows als gelöscht markieren, dann lokale Rows für Speichern vorbereiten
            applyConflictToTables(dataServer, changedMonthsByStorage, 'abgleichen-zuerst');

            Storage.remove('dataServer');
            gibAutoSaveFrei();
            await speichereLokaleDaten();
            clearLoading('btnAuswaehlen');
            buttonDisable(false);
          },
          dismiss: true,
          class: ['u-min-w-120'],
        },
        {
          text: 'Vergleichen & manuell speichern',
          /** Pausiert AutoSave, markiert die Abweichungen und zeigt das Review-Banner; gespeichert wird erst dessen "Übernehmen". */
          function: () => {
            buttonDisable(true);

            applyConflictToTables(dataServer, changedMonthsByStorage, 'markieren-zuerst');

            showReviewBanner(buildReviewResources(grouped), async () => {
              gibAutoSaveFrei();
              buttonDisable(false);
              await speichereLokaleDaten();
            });

            Storage.remove('dataServer');
            clearLoading('btnAuswaehlen');
          },
          dismiss: true,
          class: ['u-min-w-120'],
        },
      ],
    });
  } else {
    clearLoading('btnAuswaehlen');
    buttonDisable(false);
  }

  // Pending AutoSave-Timer abbrechen, bevor neu geladen wird — sonst zeigt der Status-Indicator
  // nach dem Reload bis zu 10s fälschlich 'pending', obwohl alle Rows 'unchanged' sind.
  cancelAllPending();

  // Immer laden: die Sync-Ergebnisse sind lokale Daten, sofern der Abgleich sie nicht durch Serverdaten ersetzt hat.
  for (const resource of resourceDefs()) {
    document.querySelector<CustomHTMLTableElement>(`#${resource.tableId}`)?.instance.rows.load(rowsOf(resource.key));
  }

  for (const resource of resourceDefs()) {
    document
      .querySelector<CustomHTMLTableElement>(`#${resource.tableId}`)
      ?.instance.rows.setFilter(
        row => isRowInMonat(resource, row, monat) && (resource.minYear === undefined || jahr >= resource.minYear),
      );
  }

  await generateTableBerechnung(datenBerechnung, datenGeld);
  await generateEingabeMaskeEinstellungen(vorgabenU);
  if (!derselbeBenutzer()) return true;

  updateTabVisibility(vorgabenU.Einstellungen?.aktivierteTabs);
  await syncFeatureTabs(vorgabenU.Einstellungen?.aktivierteTabs);
  // Nach einem Abmelden zeigte der Rest wieder Navigation und Meldung des vorherigen Benutzers.
  if (!derselbeBenutzer()) return true;
  // Formular-Vorlagen-Cache im Hintergrund vorwaermen (nicht blockierend) -- damit ein
  // spaeterer PDF-Export auch nach Verbindungsabbruch funktioniert.
  warmeFormularCaches(vorgabenU.Einstellungen?.aktivierteTabs, monat, jahr);
  setNavigationSichtbar(true);
  const schnellzugriff = document.querySelector<HTMLDivElement>('#startSchnellzugriff');
  if (schnellzugriff) schnellzugriff.hidden = false;
  createSnackBar({
    message: `Neue Daten geladen.`,
    status: 'success',
    timeout: 3000,
    fixed: true,
  });
  // Offline (auch vor einem Neuladen) gespeicherte Einstellungen nachsenden; bei Konflikt entscheidet der Benutzer.
  if (vorhanden.length === 0 && einstellungenOffenSeit() !== null) scheduleAutoSave('settings');
  return true;
}
