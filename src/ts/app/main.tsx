import { pwaInfo } from 'virtual:pwa-info';
import { registerSW } from 'virtual:pwa-register';

import { saveEinstellungen } from '@/pages/einstellungen/model';
import logoutUser from '@/features/auth/model/logoutUser';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import { escapeHtml } from '@/shared/lib/autosave/errorHandling';
import initPullToRefresh from '@/app/shell/pullToRefresh';
import setVersionOutdated from '@/app/shell/setVersionOutdated';
import { default as Storage } from '@/shared/lib/storage/Storage';
import pruefeAppVersion from '@/app/shell/pruefeAppVersion';
import { default as setOffline } from '@/app/shell/setOffline';
import { default as storageAvailable } from '@/shared/lib/storage/storageAvailable';
import { registerHook, featureLifecycleRegistry } from '@/shared/lib/feature';
import type { FeatureContext } from '@/shared/lib/feature';
import { validateAllSequences, markStep } from '@/shared/lib/lifecycle/initSequence';
import { onEvent } from '@/shared/lib/events/appEvents';
import loadUserDaten, { verwerfeKonflikt } from '@/app/session/loadUserDaten';
import userLoginSuccess from '@/app/session/userLoginSuccess';
import { openHelpModal } from '@/widgets/help-modal/openHelpModal';
import { openOnboardingGuideOnce } from '@/features/onboarding/ui/createOnboardingGuideModal';

// Als Allererstes: Alt-Daten einer frueheren App-Version leeren, bevor Mount oder Start-Aufgaben den Speicher lesen
// (siehe `pruefeAppVersion`). Der Hinweis an den Benutzer folgt im Start-Task unten, wenn die Oberflaeche steht.
const updateBenutzer = pruefeAppVersion();

validateAllSequences();

registerHook('auth:failure', () => logoutUser({ reason: 'token-expired' }));
registerHook('auth:login-success', userLoginSuccess);
registerHook('session:load-month', loadUserDaten);
onEvent('user:logout', verwerfeKonflikt);
registerHook('session:discard-conflict', verwerfeKonflikt);
registerHook('help:open', openHelpModal);
registerHook('onboarding:open-once', openOnboardingGuideOnce);
registerHook('pre-save:settings', saveEinstellungen);
registerHook('app:version-outdated', () => setVersionOutdated(updateSW));

featureLifecycleRegistry.registerFeature({
  name: 'Admin',
  /**
   * Zeigt den Admin-Bereich und mountet den Admin-Tab (lazy geladen), sofern der Benutzer Admin ist.
   *
   * @param ctx - Feature-Kontext mit `isAdmin` und `userName`.
   */
  async register(ctx: FeatureContext): Promise<void> {
    if (ctx.isAdmin) {
      // `#admin` existiert zweimal (Desktop-Kopfzeile + Drawer-Kopie von `DBHeader`) --
      // beide Vorkommen anfassen, nicht nur das erste.
      document.querySelectorAll<HTMLDivElement>('#admin').forEach(el => (el.hidden = false));
      document.querySelector<HTMLDivElement>('#Admin')?.removeAttribute('data-gesperrt');
      const { mountAdminTab } = await import('@/pages/admin/mountAdminTab');
      mountAdminTab(ctx.userName);
    }
  },
  /** Unmountet den Admin-Tab (Modul lazy geladen). */
  async unregister(): Promise<void> {
    const { unmountAdminTab } = await import('@/pages/admin/mountAdminTab');
    unmountAdminTab();
  },
});

// Ein einmal registrierter Service Worker ueberlebt das Abschalten von `devOptions` --
// er liefert dann weiter alte Bundles aus, und Fehlerbilder ueberstehen Reload und
// Server-Neustart. Im Dev-Modus deshalb aktiv abmelden und die Caches leeren.
if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.getRegistrations().then(async registrierungen => {
    if (registrierungen.length === 0) return;
    await Promise.all(registrierungen.map(registrierung => registrierung.unregister()));
    if ('caches' in window) {
      const namen = await caches.keys();
      await Promise.all(namen.map(name => caches.delete(name)));
    }
    console.warn('Alter Service Worker abgemeldet und Caches geleert -- Seite wird neu geladen.');
    location.reload();
  });
}

const intervalMS = 60 * 60 * 1000;

const updateSW = registerSW({
  /**
   * Prueft stuendlich, ob der Service-Worker-Code auf dem Server erreichbar ist, und stoesst dann ein Update an.
   *
   * @param swUrl - URL des Service Workers.
   * @param r - Registrierung; ohne Registrierung wird kein Intervall gestartet.
   */
  onRegisteredSW(swUrl, r) {
    if (r)
      setInterval(async () => {
        if (!(!r.installing && navigator)) return;

        if ('connection' in navigator && !navigator.onLine) return;

        const resp = await fetch(swUrl, {
          cache: 'no-store',
          headers: {
            cache: 'no-store',
            'cache-control': 'no-cache',
          },
        });

        if (resp?.status === 200) await r.update();
      }, intervalMS);
  },
});
if (import.meta.env.DEV) console.log(pwaInfo ?? 'No PWA info available.');

import { initTabController, zeigeTabAusHash } from '@/shared/model/navigation/tabController';
import { createElement } from 'react';
import { mount } from '@/shared/lib/react-root/reactRoot';
import App from './App';
import { initializeAppBootstrap, registerAppStartTask } from '@/shared/lib/lifecycle/bootstrap';
import { ladeEinstellungenTeile } from '@/shared/model/einstellungen/einstellungenTeile';

console.log('Version:', import.meta.env.APP_VERSION);

// Root-Render und `initTabController()` laufen bewusst synchron beim Modul-Import, nicht als
// `registerAppStartTask`-Eintrag: ES-Imports werten VOR dem Top-Level-Code aus, daher steht `auth/index.ts`s
// Start-Task (`import './app/session'` unten) trotz spaeterer Quelltextposition VOR einem hier
// registrierten in der Queue. Er greift ueber `selectYear` -> `setMonatJahr` auf `#Monat` zu, das erst
// `AppHeader`s Mount erzeugt. Gemountet wird ueber `mount()` (per `flushSync`), nicht ueber
// `createRoot().render()`: nur so laufen auch die `useEffect`-Hooks (z. B. Tabellen-Erzeugung in
// `EinstellungenTab`) synchron, bevor der erste Start-Task (spaetestens bei `window: 'load'`) ihre
// Elemente erwartet.
// Die Einstellungen-Slots der Features (Abschnitte im Akkordeon) vorher laden: kaemen sie erst nach dem Mount, wuerden die
// Feld-Komponenten des Einstellungen-Tabs neu gemountet und Handler, die ein Start-Task an sie gehaengt hat, gingen verloren.
await ladeEinstellungenTeile();

const appRoot = document.getElementById('app');
if (appRoot) {
  try {
    mount(appRoot, createElement(App));
  } catch (fehler) {
    console.error('Mount fehlgeschlagen:', fehler);
    appRoot.textContent = 'Die App konnte nicht geladen werden. Bitte Seite neu laden.';
  }
}

// Die mobile Navigations-Schublade bringt `DBHeader` (AppHeader.tsx) eingebaut mit.
initTabController();

// Muss nach dem Root-Mount stehen: `.db-shell-content` entsteht erst mit `App.tsx`s Baum.
initPullToRefresh();

registerAppStartTask(() => {
  if (updateBenutzer !== null) {
    // Speicher ist schon geleert (`pruefeAppVersion`); `logoutUser` setzt nur noch die Oberflaeche auf "abgemeldet".
    logoutUser({ serverLogout: false, reason: 'version-mismatch' });
    createSnackBar({
      message: `Hallo ${escapeHtml(updateBenutzer)},<br/>die App hat ein Update erhalten.<br/>Bitte melde dich neu an, um<br/>die neuen Funktionen zu nutzen.`,
      timeout: 10000,
      fixed: true,
    });
  }
  if (!storageAvailable('localStorage')) {
    createSnackBar({
      message: 'Bitte Cookies zulassen!',
      dismissible: true,
      status: 'error',
      timeout: false,
      position: 'tc',
      fixed: false,
    });
  }
  // Listener auch beim Offline-Start: nach dem ersten Wieder-online muss das naechste Offline ankommen.
  window.addEventListener('offline', setOffline);
  if (!navigator.onLine) setOffline();

  // `zeigeTabAusHash()` IMMER aufrufen (nicht nur wenn angemeldet): `tabController.ts`s Login-Gate
  // (`zeigeTab()`, geschuetzte Haupttabs -> `start`) korrigiert einen Deep-Link-/Alt-Hash (`#EWT` u.ae.)
  // sonst nicht -- die Adressleiste bliebe falsch, obwohl `start` angezeigt wird. `scrollTo(0, 1)`
  // (Mobile-Safari: Adressleiste einklappen) nur fuer den eingeloggten Fall.
  const hashGezeigt = zeigeTabAusHash();
  if (Storage.check('Benutzer') && hashGezeigt) window.scrollTo(0, 1);

  markStep('boot', 'boot:main-ui');
});

import '@/pages/berechnung';
import '@/pages/einstellungen';
import './session';
import '@/app/features';

initializeAppBootstrap();

// Reihenfolge ist bedeutsam: erst die Layer-Deklaration, dann DB UX, dann die App-Styles.
import '../../scss/layers.scss';
import '../../scss/db-ux.css';
import '../../scss/db-gegenregeln.scss';
import '../../scss/styles.scss';
