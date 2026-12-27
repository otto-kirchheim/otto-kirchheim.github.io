import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import type { CustomHTMLTableElement } from '@/types';
import { isRowInMonat, resourceDefs } from '@/shared/lib/ressource/resourceConfig';
import { default as Storage } from '@/shared/lib/storage/Storage';
import { default as buttonDisable } from '@/shared/ui/button-loading/buttonDisable';
import { istVersionVeraltet } from '@/shared/api/FetchRetry';
import { getStoredMonatJahr } from '@/shared/lib/date/dateStorage';
import setMonatJahr from './setMonatJahr';

/**
 * Reagiert auf eine Änderung von Monat oder Jahr: gleicht die Kopien des Felds an und wechselt bei gleichem Jahr den Monat (Speichern, Überschriften, Tabellenfilter).
 * Bei anderem Jahr bleiben die Knöpfe gesperrt, bis das Jahr über "Auswählen" geladen wird.
 *
 * @param event - Auslösendes `change`-Ereignis von `#Monat` oder `#Jahr`; ohne Ereignis entfällt nur der Abgleich der Feldkopien.
 * @throws {Error} Wenn `#Monat` oder `#Jahr` fehlt.
 */
export default function changeMonatJahr(event?: Event): void {
  // `#Monat` existiert zweimal (Desktop- und Mobile-Kopie im `AppHeader`), beide sind unkontrollierte
  // `<select>`-Elemente ohne React-Bindung. Ändert der User eine Kopie, muss die andere (und jeder spätere
  // `querySelector` in diesem Modul) denselben Wert sehen, sonst liest der Rest der Funktion die alte Kopie.
  const zielInput = event?.target as HTMLInputElement | undefined;
  if (zielInput?.id === 'Monat' || zielInput?.id === 'Jahr') {
    document
      .querySelectorAll<HTMLInputElement>(`#${zielInput.id}`)
      .forEach(el => el !== zielInput && (el.value = zielInput.value));
  }

  const monatInput = document.querySelector<HTMLInputElement>('#Monat');
  const jahrInput = document.querySelector<HTMLInputElement>('#Jahr');
  if (!monatInput || !jahrInput) throw new Error('Input Monat oder Jahr nicht gefunden');

  if (Storage.compare<number>('Jahr', Number(jahrInput.value))) {
    buttonDisable(false);
    // Gesperrt bleiben bei veralteter App-Version (`setVersionOutdated`, nichts liesse sich senden) und solange das
    // neue Jahr noch laedt: die Tabellen zeigen dann noch das alte.
    const jahrLaedt = Storage.get<boolean>('Jahreswechsel', { default: false });
    if (!navigator.onLine || istVersionVeraltet() || jahrLaedt) buttonDisable(true);

    if (!Storage.compare<number>('Monat', Number(monatInput.value))) {
      const jahr = Number(jahrInput.value);
      const monat = Number(monatInput.value);
      Storage.set('Monat', monat);
      setMonatJahr(jahr, monat);
      changeMonatTableData({ monat });

      createSnackBar({ message: `Monat geändert.`, status: 'success', timeout: 3000, fixed: true });
    }
    return;
  } else changeMonatTableData();

  // Ausnahme statt nachtraeglichem `disabled = false`: `DBLoadingButton` liest den globalen Zustand und
  // sperrt "Auswählen" sonst beim naechsten Render wieder.
  buttonDisable(true, navigator.onLine ? 'btnAuswaehlen' : undefined);
}

/**
 * Setzt den Monatsfilter der Tabellen aller angemeldeten Features. Ressourcen mit `filterMinYear` (Neben) zeigen davor keine Zeilen.
 *
 * @param options - `monat`: Monat, nach dem gefiltert wird; ohne Angabe der gespeicherte Monat.
 */
export function changeMonatTableData({ monat }: { monat?: number } = {}) {
  const { monat: storedMonat, jahr } = getStoredMonatJahr();
  const activeMonat = monat ?? storedMonat;

  for (const resource of resourceDefs()) {
    document
      .querySelector<CustomHTMLTableElement>(`#${resource.tableId}`)
      ?.instance.rows.setFilter(
        row =>
          isRowInMonat(resource, row, activeMonat) &&
          (resource.filterMinYear === undefined || jahr >= resource.filterMinYear),
      );
  }
}
