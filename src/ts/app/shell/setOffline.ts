import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import { aktualisiereButtonSperre } from '@/shared/ui/button-loading/buttonDisable';
import { synchronisiereNachVerbinden } from '@/shared/lib/autosave/autoSave';
import { merkeAbgleichOffen } from '@/shared/lib/autosave/abgleich';
import Storage from '@/shared/lib/storage/Storage';

/**
 * Schaltet die App in den Offline-Zustand: sperrt die Buttons, die den Server brauchen (ohne `data-offline-ok`), und
 * zeigt eine dauerhafte Meldung. Sobald der Browser wieder online ist (einmalig), werden sie freigegeben, bei Bedarf
 * wird mit dem Server abgeglichen und die Meldung durch eine kurze Online-Meldung ersetzt.
 */
export default function setOffline(): void {
  aktualisiereButtonSperre();
  merkeAbgleichOffen();
  const offlineSnackbar = createSnackBar({
    message: 'Du bist offline',
    icon: '!',
    dismissible: false,
    status: 'error',
    timeout: false,
    position: 'tc',
    fixed: true,
  });

  /** Einmaliger `online`-Handler: hebt den Offline-Zustand wieder auf. */
  const onlineHandler = () => {
    aktualisiereButtonSperre();
    if (Storage.check('Benutzer')) void synchronisiereNachVerbinden();
    offlineSnackbar.Close();
    createSnackBar({
      message: 'Du bist wieder online',
      dismissible: false,
      timeout: 2000,
      position: 'tc',
      fixed: true,
    });
  };

  window.addEventListener('online', onlineHandler, { once: true });
}
