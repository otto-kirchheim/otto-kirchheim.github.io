import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import { sperreFuerVeralteteVersion } from '@/shared/ui/button-loading/buttonDisable';

/** Hoechstens so lange auf den neuen Service Worker warten, dann trotzdem neu laden. Auf dem Handy dauert es 20-30 s. */
const SW_WARTEZEIT_MS = 60000;

/**
 * Wartet, bis der neue Worker aktiv oder verworfen ist (Installation gescheitert), hoechstens `SW_WARTEZEIT_MS`.
 *
 * @param worker - Worker, der installiert wird oder wartet.
 */
function warteAufWorker(worker: ServiceWorker): Promise<void> {
  return new Promise<void>(fertig => {
    const zeit = setTimeout(fertig, SW_WARTEZEIT_MS);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        clearTimeout(zeit);
        fertig();
      }
    });
  });
}

/**
 * Holt die neue App-Version und laedt neu. `updateSW(true)` allein reicht nicht: mit `registerType: 'autoUpdate'` gibt es
 * meist keinen wartenden Service Worker, dann tut der Aufruf nichts und der Knopf wirkte wirkungslos (der Hinweis kommt
 * oft vom Backend per `426`, bevor der Service Worker die neue Version ueberhaupt kennt). Deshalb: Update anstossen, auf
 * einen neuen Worker kurz warten und in jedem Fall neu laden.
 *
 * @param updateSW - Service-Worker-Update aus `registerSW`.
 */
export async function aktualisiereApp(updateSW: (reloadPage?: boolean) => Promise<void>): Promise<void> {
  try {
    await updateSW(true);
  } catch {
    /* kein wartender Worker -- unten weiter */
  }
  const registrierung = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (registrierung) {
    await registrierung.update().catch(() => undefined);
    const neu = registrierung.installing ?? registrierung.waiting;
    if (neu) await warteAufWorker(neu);
  }
  location.reload();
}

/**
 * Ersetzt den Hinweis durch eine Ladeanzeige: das Update dauert, ohne sie wirkt der Knopf wirkungslos.
 *
 * @param updateSW - Service-Worker-Update aus `registerSW`.
 */
function starteAktualisierung(updateSW: (reloadPage?: boolean) => Promise<void>): void {
  createSnackBar({
    message: 'Die neue Version wird geladen. Das kann bis zu einer Minute dauern, danach startet die App neu.',
    dismissible: false,
    status: 'info',
    timeout: false,
    position: 'tc',
    fixed: true,
  });
  void aktualisiereApp(updateSW);
}

/**
 * Meldet eine neue App-Version: sperrt die Buttons und zeigt eine dauerhafte Meldung mit Aktualisieren-Knopf.
 *
 * @param updateSW - Service-Worker-Update aus `registerSW`.
 */
export default function setVersionOutdated(updateSW: (reloadPage?: boolean) => Promise<void>): void {
  sperreFuerVeralteteVersion();
  createSnackBar({
    message: 'Eine neue App-Version ist verfügbar.',
    dismissible: false,
    status: 'warning',
    timeout: false,
    position: 'tc',
    fixed: true,
    actions: [{ text: 'Jetzt aktualisieren', function: () => starteAktualisierung(updateSW), dismiss: true }],
  });
}
