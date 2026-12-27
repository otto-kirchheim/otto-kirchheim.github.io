import { saveAs } from 'file-saver';
import Storage from '../storage/Storage';
import { merkeBenutzer } from '../storage/benutzerStand';
import buttonDisable from '../../ui/button-loading/buttonDisable';
import clearLoading from '../../ui/button-loading/clearLoading';
import setLoading from '../../ui/button-loading/setLoading';
import { createSnackBar } from '../../ui/snackbar/CustomSnackbar';
import type { IVorgabenGeld, IVorgabenU } from '@/types';
import { featureRegistry } from '@/shared/lib/feature';
import type { FeaturePdfModus } from '@/shared/lib/feature';
import dayjs from '@/shared/lib/date/configDayjs';
import { baueBasisDaten, vorgabenGeldImMonat } from './basisDaten';
import { ladeUndErzeugePdf } from './ladeFormular';
import { signaturDialog } from './signaturDialog';

/**
 * Erzeugt das PDF eines Formulars aus den Tabellendaten des aktuellen Monats und laedt es herunter.
 * Bricht ohne Button still ab, ebenso bei Abmelden oder Benutzerwechsel waehrend der Erzeugung. Offline nutzt der
 * Export die zwischengespeicherte Vorlage (`ladeFormular.ts`). Fehler erscheinen als Snackbar, Button-Sperre und
 * Ladeanzeige werden am Ende immer zurueckgesetzt.
 *
 * @param button - Ausloesender Button (Id fuer die Ladeanzeige); bei `null` passiert nichts.
 * @param modus - Formular-Modus eines Features (`meta.pdf.modus`): `B` Bereitschaft, `E` EWT, `N` Nebengeld, `EA` Entgeltausgleich.
 * @throws {Error} Bei unbekanntem `modus` ('Modus fehlt').
 */
export default async function generatePDF(button: HTMLButtonElement | null, modus: FeaturePdfModus): Promise<void> {
  if (button === null) return;

  setLoading(button.id);
  buttonDisable(true);
  const derselbeBenutzer = merkeBenutzer();

  const VorgabenGeld: IVorgabenGeld = Storage.get('VorgabenGeld', { check: true });

  const Monat = Storage.get<number>('Monat', { check: true });
  const Jahr = Storage.get<number>('Jahr', { check: true });
  const localVorgabenU = Storage.get<IVorgabenU>('VorgabenU', { check: true });
  const vorgabenGeld = vorgabenGeldImMonat(VorgabenGeld, Monat);
  const data = baueBasisDaten(localVorgabenU, vorgabenGeld, Monat, Jahr);

  // Das Feature zum Modus liefert Formular, Dateiprefix und (lazy) den Datenaufbau.
  const feature = featureRegistry.metaByPdfModus(modus);
  if (!feature) throw new Error('Modus fehlt');

  try {
    console.time('generatePDF');

    // Daten: CustomTable-Zeilen -> kanonisches PDF-Daten-Format (datenKatalog.ts/wert.ts), aufgebaut vom Feature.
    const pdfTeil = await featureRegistry.load(feature.id, 'pdf');
    if (!derselbeBenutzer()) return;
    Object.assign(data, pdfTeil.baueDaten({ monat: Monat, jahr: Jahr, vorgabenU: localVorgabenU, vorgabenGeld }));

    // Die Formularversion wird server-seitig aufgelöst (`GET /formulare/<formular>?stichtag=`), das PDF
    // client-seitig per `build()` erzeugt. Stichtag = erster Tag des Exportmonats (ein Formularwechsel
    // mitten im Monat ist die Ausnahme). `data` hat bereits die Form, die `build()` als `Daten` braucht.
    const { formular, dateiPraefix } = feature.pdf;
    const stichtag = dayjs([Jahr, Monat - 1, 1]).format('YYYY-MM-DD');
    const signatur = await signaturDialog();
    if (!derselbeBenutzer()) return;
    const bytes = await ladeUndErzeugePdf(formular, stichtag, data, signatur.png, signatur.digital);
    const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });

    const { Nachname, Vorname, Gewerk, ErsteTkgSt } = localVorgabenU.Pers;
    const monatStr = String(Monat).padStart(2, '0');
    const dateiName = `${dateiPraefix} ${Nachname} ${Vorname.charAt(0)}. ${Gewerk} ${ErsteTkgSt} ${monatStr}.${Jahr}.pdf`;

    if (derselbeBenutzer()) saveAs(blob, dateiName);
  } catch (error: unknown) {
    console.error('Fehler', error instanceof Error ? error.message : error);
    createSnackBar({
      message: `Download fehlerhaft:<br/>${error instanceof Error ? error.message : String(error)}`,
      status: 'error',
      timeout: 3000,
      fixed: true,
    });
  } finally {
    console.timeEnd('generatePDF');
    buttonDisable(false);
    clearLoading(button.id);
  }
}
