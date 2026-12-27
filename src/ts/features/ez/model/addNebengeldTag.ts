import type { CustomTable } from '@/shared/ui/custom-table/CustomTable';
import dayjs from '@/shared/lib/date/configDayjs';
import { persistNebengeldTableData } from '.';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import type { IDatenN } from '@/types';
import {
  formatNebengeldZulagen,
  readNebengeldZulagenFromForm,
  validateNebengeldZulagen,
  validateZulagenMonatsgrenze,
} from './nebengeldZulagen';

/**
 * Übernimmt den im Add-Modal gewählten EWT-Tag samt Zulagen und Auftragsnummer als Nebengeld-Zeile und speichert die Tabelle.
 * Ungültige Zulagen, zu viele verschiedene im Monat oder ein bereits vorhandener Tag brechen mit einer Warnung ab. Die gewählte Option wird gesperrt und die nächste freie vorausgewählt.
 *
 * @param form - Formular- oder Modal-Container mit `#Tag`, `#AuftragN` und den Zulagen-Inputs.
 * @param tableN - Nebengeld-Tabelle, der die Zeile hinzugefügt wird.
 * @throws {Error} Wenn `#Tag` oder `#AuftragN` fehlt.
 */
export default function addNebengeldTag(form: HTMLDivElement | HTMLFormElement, tableN: CustomTable<IDatenN>): void {
  const select = form.querySelector<HTMLSelectElement>('#Tag');
  if (!select) throw new Error("Select element with ID 'Tag' not found");
  let idN = select.selectedIndex;
  if (idN < 0) return;
  const daten = JSON.parse(select.value) as IDatenN;
  const Zulagen = readNebengeldZulagenFromForm(form);
  const validationErrors = validateNebengeldZulagen(Zulagen);
  if (validationErrors.length > 0) {
    createSnackBar({
      message: validationErrors.join('<br/>'),
      status: 'warning',
      timeout: 5000,
      fixed: true,
    });
    return;
  }

  daten.Zulagen = Zulagen;
  daten.zulagenAnzeigeN = formatNebengeldZulagen(Zulagen);

  const inputAuftragN = form.querySelector<HTMLInputElement>('#AuftragN');
  if (!inputAuftragN) throw new Error("Input element with ID 'AuftragN' not found");
  daten.Auftragsnummer = inputAuftragN.value;

  const limitErrors = validateZulagenMonatsgrenze(tableN.rows.array, daten);
  if (limitErrors.length > 0) {
    createSnackBar({
      message: limitErrors.join('<br/>'),
      status: 'warning',
      timeout: 8000,
      fixed: true,
    });
    return;
  }

  select.options[idN].selected = false;
  select.options[idN].disabled = true;
  idN++;
  while (idN < select.length) {
    if (!select.options[idN].disabled) {
      select.options[idN].selected = true;
      break;
    }
    idN++;
  }

  inputAuftragN.value = '';

  const ftN = tableN;

  const hasDuplicateDay = ftN.rows.array.some(existingRow => {
    if (existingRow._state === 'deleted') return false;
    return dayjs(existingRow.cells.Tag, 'DD.MM.YYYY').isSame(dayjs(daten.Tag, 'DD.MM.YYYY'), 'day');
  });

  if (hasDuplicateDay) {
    createSnackBar({
      message: 'Nebenbezug<br/>Für diesen Tag existiert bereits ein Eintrag.',
      status: 'warning',
      timeout: 3500,
      fixed: true,
    });
    return;
  }

  // Statt eines neuen Datensatzes einen bereits zum Löschen vorgemerkten Eintrag
  // für denselben Tag reaktivieren (bleibt als Update statt Delete+Create erhalten).
  const deletedRowSameTag = ftN.rows.array.find(
    existingRow =>
      existingRow._state === 'deleted' &&
      dayjs(existingRow.cells.Tag, 'DD.MM.YYYY').isSame(dayjs(daten.Tag, 'DD.MM.YYYY'), 'day'),
  );

  if (deletedRowSameTag) {
    deletedRowSameTag.undoDelete();
    deletedRowSameTag.val(daten);
  } else {
    ftN.rows.add(daten);
  }
  persistNebengeldTableData(ftN);
}
