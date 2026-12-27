import { default as Storage } from '@/shared/lib/storage/Storage';
import { getUserCookie } from '@/shared/api/token/decodeAccessToken';
import { default as setLoading } from '@/shared/ui/button-loading/setLoading';
import { invokeHook } from '@/shared/lib/feature';
import { laufenderAbgleich } from '@/shared/lib/autosave/abgleich';
import setMonatJahr from '@/shared/model/period/setMonatJahr';
import { changeMonatTableData } from '@/shared/model/period/changeMonatJahr';
import { default as buttonDisable } from '@/shared/ui/button-loading/buttonDisable';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';

/**
 * Nimmt einen Jahreswechsel zurück, dessen Daten nicht geladen werden konnten: Tabellen und Storage enthalten noch das
 * alte Jahr und dürfen nicht unter dem neuen angezeigt oder gespeichert werden.
 *
 * @param vorher - Zuvor geladener Monat und Jahr.
 * @param zielJahr - Jahr, das nicht geladen werden konnte.
 */
function nimmJahreswechselZurueck(vorher: { monat: number; jahr: number }, zielJahr: number): void {
  // Inzwischen abgemeldet oder ein anderes Jahr gewählt: nichts anfassen.
  if (!Storage.check('Jahr') || !Storage.compare<number>('Jahr', zielJahr)) return;

  // Sonst verwürfe der nächste Abgleich im alten Jahr die offenen lokalen Zeilen.
  Storage.remove('Jahreswechsel');
  Storage.set('Jahr', vorher.jahr);
  Storage.set('Monat', vorher.monat);
  setMonatJahr(vorher.jahr, vorher.monat);
  // Ein Monatswechsel waehrend des Ladens hat die Tabellen umgefiltert.
  changeMonatTableData({ monat: vorher.monat });
  const jahrInput = document.querySelector<HTMLInputElement>('#Jahr');
  if (jahrInput) jahrInput.value = String(vorher.jahr);
  buttonDisable(false);
  createSnackBar({
    message: `Jahr ${zielJahr} konnte nicht geladen werden.<br/>Es bleibt bei ${vorher.jahr}.`,
    status: 'warning',
    timeout: 6000,
    fixed: true,
  });
}

/**
 * Wählt Monat und Jahr aus: merkt sie im Storage (Jahreswechsel wird vermerkt), aktualisiert die Überschriften und lädt bei angemeldetem Benutzer die Daten. Offline passiert nichts.
 * Ohne vorgegebenen Monat ("Auswählen") springt ein Jahreswechsel vorwärts auf Januar, rückwärts auf Dezember.
 *
 * @param monat - Monat 1-12; ohne Angabe aus `#Monat`.
 * @param jahr - Jahr; ohne Angabe aus `#Jahr`.
 * @throws {Error} Wenn ein benötigtes Eingabefeld fehlt.
 */
export default function selectYear(monat?: number, jahr?: number): void {
  // Kein eigener Offline-Hinweis hier: `setOffline.ts` zeigt bereits eine dauerhafte,
  // globale Banner fuer die ganze Session, solange `navigator.onLine === false`.
  if (!navigator.onLine) return;

  // Waehrend eines Abgleichs nach einer Offline-Phase wird erst danach gewechselt: zwei Ladevorgaenge zugleich
  // vermischten die Jahre.
  const abgleich = laufenderAbgleich();
  if (abgleich) {
    setLoading('btnAuswaehlen');
    void abgleich.then(() => selectYear(monat, jahr));
    return;
  }

  const monatVorgegeben = Boolean(monat);

  if (!monat) {
    const monatInput = document.querySelector<HTMLInputElement>('#Monat');
    if (!monatInput) throw new Error('Monats Input nicht gefunden');
    monat = +monatInput.value;
  }

  if (!jahr) {
    const jahrInput = document.querySelector<HTMLInputElement>('#Jahr');
    if (!jahrInput) throw new Error('Jahres Input nicht gefunden');
    jahr = +jahrInput.value;
  }

  setLoading('btnAuswaehlen');

  let vorher: { monat: number; jahr: number } | undefined;
  if (Storage.check('Jahr') && Storage.check('Monat'))
    if (!Storage.compare<number>('Jahr', jahr)) {
      vorher = {
        monat: Storage.get<number>('Monat', { check: true }),
        jahr: Storage.get<number>('Jahr', { check: true }),
      };
      Storage.set('Jahreswechsel', true);
      if (!monatVorgegeben) monat = jahr > vorher.jahr ? 1 : 12;
    }

  Storage.set('Jahr', jahr);
  Storage.set('Monat', monat);

  setMonatJahr(jahr, monat);

  if (!getUserCookie()) return;
  const geladen = invokeHook('session:load-month', monat, jahr);
  if (vorher) {
    const zurueck = vorher;
    void geladen?.then(erfolgreich => {
      if (erfolgreich === false) nimmJahreswechselZurueck(zurueck, jahr);
    });
  }
}
