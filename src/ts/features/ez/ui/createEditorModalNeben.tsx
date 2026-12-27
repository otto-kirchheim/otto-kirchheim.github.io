import { Gruppe } from '@/shared/ui/gruppe/Gruppe';
import { createRef, type ChangeEvent, type SubmitEvent } from 'react';

import type { Column } from '@/shared/ui/custom-table/CustomTable';
import { CustomTable, Row } from '@/shared/ui/custom-table/CustomTable';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import MyFormModal from '@/shared/ui/modal/MyFormModal';
import MyInput from '@/shared/ui/form/MyInput';
import MyModalBody from '@/shared/ui/modal/MyModalBody';
import MySelect from '@/shared/ui/form/MySelect';
import showModal, { beiModalSchliessen, schliesseModal } from '@/shared/ui/modal/showModal';
import getEwtDatenFuerZuordnung from '@/shared/lib/ressource/getEwtDatenFuerZuordnung';
import type { CustomHTMLDivElement, IDatenEWT, IDatenN } from '@/types';
import Storage from '@/shared/lib/storage/Storage';
import { default as checkMaxTag } from '@/shared/lib/validation/checkMaxTag';
import dayjs from '@/shared/lib/date/configDayjs';
import { onEvent } from '@/shared/lib/events/appEvents';
import {
  applySelectOptions,
  formatNebengeldZulagen,
  getConfiguredNebenZulagen,
  normalizeNebengeldZulagen,
  persistNebengeldTableData,
  readNebengeldZulagenFromForm,
  validateNebengeldZulagen,
  validateZulagenMonatsgrenze,
} from '../model';

/**
 * Sucht eine Spalte der Nebenbezug-Tabelle.
 *
 * @param row - Tabelle oder Zeile, deren Spalten durchsucht werden.
 * @param columnName - Spaltenname.
 * @returns Die Spalte.
 * @throws {Error} Wenn die Spalte fehlt.
 */
const getColumn = (row: CustomTable<IDatenN> | Row<IDatenN>, columnName: string): Column<IDatenN> => {
  const column = row.columns.array.find(column => column.name === columnName);
  if (!column) throw Error(`Spalte ${columnName} nicht gefunden`);
  return column;
};

/**
 * Baut das Zeit-Eingabefeld einer Spalte; bei einer Zeile mit deren Wert vorbelegt.
 *
 * @param row - Tabelle (neu) oder Zeile (bearbeiten).
 * @param columnName - Spaltenname.
 * @param options - `required` macht das Feld zum Pflichtfeld.
 * @returns Eingabefeld.
 */
const createTimeElement = (
  row: CustomTable<IDatenN> | Row<IDatenN>,
  columnName: string,
  options?: { required?: boolean },
) => {
  const column = getColumn(row, columnName);
  return (
    <MyInput
      key={column.name}
      divClass="sp-6"
      type={column.type ?? 'time'}
      id={column.name}
      name={column.longTitle}
      value={row instanceof Row ? String(row.cells[column.name] ?? '') : ''}
      {...options}
    >
      {column.longTitle}
    </MyInput>
  );
};

/**
 * Baut das Pflicht-Textfeld einer Spalte mit genau 9 Zeichen (Auftragsnummer); bei einer Zeile vorbelegt.
 *
 * @param row - Tabelle (neu) oder Zeile (bearbeiten).
 * @param columnName - Spaltenname.
 * @returns Eingabefeld.
 */
const createTextElement = (row: CustomTable<IDatenN> | Row<IDatenN>, columnName: string) => {
  const column = getColumn(row, columnName);
  return (
    <MyInput
      divClass="sp-6"
      type={column.type ?? 'text'}
      id={column.name}
      name={column.longTitle}
      value={row instanceof Row ? String(row.cells[column.name] ?? '') : undefined}
      minLength={9}
      maxLength={9}
      required
    >
      {column.longTitle}
    </MyInput>
  );
};

/**
 * Öffnet den Editor-Modal für einen Nebenbezug: neu, wenn `row` die Tabelle ist, sonst Bearbeiten der Zeile. Optional
 * ist ein EWT-Eintrag zuordenbar; dann sind Tag, Beginn und Ende von ihm übernommen und der Tag gesperrt. Pro Tag ist
 * nur ein Nebenbezug erlaubt.
 *
 * @param row - Tabelle (neue Zeile) oder zu bearbeitende Zeile.
 * @param titel - Titel des Modals.
 * @throws {Error} Wenn `row` weder Tabelle noch Zeile ist oder die Formular-Referenz fehlt.
 */
export default function EditorModalNeben(row: CustomTable<IDatenN> | Row<IDatenN>, titel: string): void {
  const ref = createRef<HTMLFormElement>();

  const Monat: number = Storage.get<number>('Monat', { check: true }) - 1;
  const Jahr: number = Storage.get<number>('Jahr', { check: true });

  let datum: dayjs.Dayjs;
  if (row instanceof Row) {
    datum = dayjs(row.cells.Tag, 'DD.MM.YYYY');
  } else if (row instanceof CustomTable) {
    datum = dayjs([Jahr, Monat, checkMaxTag(Jahr, Monat)]);
  } else throw new Error('unbekannter Fehler');

  const dataE = getEwtDatenFuerZuordnung('ez', { scope: 'monat', filter: 'starttag', excludeDeleted: true });
  const ewtMap = new Map<string, IDatenEWT>(dataE.filter(e => e._id).map(e => [e._id as string, e]));
  const existingZulagen = row instanceof Row ? normalizeNebengeldZulagen(row.cells) : [];
  const configuredZulagen = getConfiguredNebenZulagen(existingZulagen.map(zulage => zulage.Typ));

  const currentEwtRef = row instanceof Row ? row.cells.EWT : undefined;

  const usedEwtRefs = new Set(
    Storage.get<IDatenN[]>('dataN', { default: [] })
      .filter(n => n.EWT && n.EWT !== currentEwtRef)
      .map(n => n.EWT as string),
  );

  /**
   * Baut die Optionen der EWT-Auswahl ("keine Zuordnung" plus EWT-Tage). Deaktiviert sind noch nicht gespeicherte Tage
   * und Tage, die schon einem anderen Nebenbezug zugeordnet sind.
   *
   * @param rows - EWT-Einträge des aktiven Monats.
   * @returns Select-Optionen.
   */
  const buildEwtOptions = (rows: IDatenEWT[]) => [
    { value: '', text: '— keine Zuordnung —', selected: !currentEwtRef },
    ...rows.map(day => {
      const tag = dayjs(day.Tag).format('DD | dd');
      let text = tag;
      if (day.Schicht === 'N') text = `${tag} | Nacht`;
      else if (day.Schicht === 'BN') text = `${tag} | Nacht / Bereitschaft`;
      const isUnsynced = !day._id || day.__localState === 'modified';
      if (isUnsynced) text += ' (wird noch gespeichert)';
      return {
        value: day._id ?? '',
        text,
        selected: currentEwtRef === day._id,
        disabled: isUnsynced || usedEwtRefs.has(day._id ?? ''),
      };
    }),
  ];

  const ewtOptions = buildEwtOptions(dataE);

  /**
   * Sperrt bei gewählter EWT-Zuordnung das Tag-Feld und übernimmt Tag, Beginn und Ende aus dem EWT-Eintrag.
   *
   * @param evt - Change-Event der EWT-Auswahl.
   */
  const handleEwtChange = (evt: ChangeEvent<HTMLSelectElement>): void => {
    const select = evt.target as HTMLSelectElement;
    const selectedId = select.value;
    const currentForm = ref.current;
    if (!currentForm) return;
    const tagInput = currentForm.querySelector<HTMLInputElement>('#Tag');
    if (tagInput) tagInput.disabled = Boolean(selectedId);
    if (!selectedId) return;
    const entry = ewtMap.get(selectedId);
    if (!entry) return;
    const beginInput = currentForm.querySelector<HTMLInputElement>('#Beginn');
    const endeInput = currentForm.querySelector<HTMLInputElement>('#Ende');
    if (tagInput) tagInput.value = dayjs(entry.Tag).format('YYYY-MM-DD');
    if (beginInput) beginInput.value = entry.beginE as string;
    if (endeInput) endeInput.value = entry.endeE as string;
  };

  const modal: CustomHTMLDivElement<IDatenN> = showModal(
    <MyFormModal
      myRef={ref}
      title={titel}
      submitText={row instanceof Row ? 'Speichern' : undefined}
      helpContext={row instanceof Row ? 'modal.nebenEintrag.edit' : 'modal.nebenEintrag.add'}
      errorMessage={row instanceof Row && row.isError ? (row._errorMessage ?? undefined) : undefined}
      onSubmit={onSubmit()}
    >
      <MyModalBody>
        {dataE.length > 0 && (
          <MySelect
            id="ewtRefSelect"
            title="EWT-Eintrag (optional)"
            options={ewtOptions}
            changeHandler={handleEwtChange}
          />
        )}

        <MyInput
          divClass="sp-6"
          required
          type="date"
          id="Tag"
          name={row.columns.array.find(column => column.name === 'Tag')?.title ?? 'Tag'}
          min={datum.startOf('M').format('YYYY-MM-DD')}
          max={datum.endOf('M').format('YYYY-MM-DD')}
          value={datum.format('YYYY-MM-DD')}
        >
          {row.columns.array.find(column => column.name === 'Tag')?.title ?? 'Tag'}
        </MyInput>

        {createTextElement(row, 'Auftragsnummer')}

        {['Beginn', 'Ende'].map(value => createTimeElement(row, value, { required: true }))}

        <Gruppe titel="Zulagen">
          <div className="raster abstand-2">
            {configuredZulagen.map(zulage => {
              const currentValue = existingZulagen.find(item => item.Typ === zulage.code)?.Wert ?? 0;
              return (
                <MyInput
                  key={zulage.code}
                  divClass="sp-6"
                  type="number"
                  id={`zulage-${zulage.code}`}
                  name={`${zulage.code} ${zulage.label}`}
                  value={currentValue}
                  min={'0'}
                  max={zulage.entryRule.maxEntriesPerDay ? String(zulage.entryRule.maxEntriesPerDay) : '600'}
                  required={false}
                  step={'1'}
                  dataZulageInputCode={zulage.code}
                >
                  {`${zulage.code} ${zulage.shortLabel}`}
                </MyInput>
              );
            })}
          </div>
        </Gruppe>
      </MyModalBody>
    </MyFormModal>,
  );

  if (ref.current === null) throw new Error('referenz nicht gesetzt');
  const form = ref.current;

  const initialEwtRef = form.querySelector<HTMLSelectElement>('#ewtRefSelect')?.value;
  const tagInput = form.querySelector<HTMLInputElement>('#Tag');
  if (tagInput) tagInput.disabled = Boolean(initialEwtRef);

  modal.row = row;

  const unsubscribeEwtSync = onEvent('data:changed', ({ resource }) => {
    if (resource !== 'EWT' && resource !== 'all') return;
    const select = form.querySelector<HTMLSelectElement>('#ewtRefSelect');
    if (!select) return;
    const freshDataE = getEwtDatenFuerZuordnung('ez', { scope: 'monat', filter: 'starttag', excludeDeleted: true });
    applySelectOptions(select, buildEwtOptions(freshDataE));
  });
  beiModalSchliessen(unsubscribeEwtSync);

  /**
   * Baut den Submit-Handler: prüft Zulagen und doppelte Tage, schreibt bzw. fügt die Zeile ein, schließt den Modal und
   * speichert die Tabelle.
   *
   * @returns Submit-Handler.
   */
  function onSubmit(): (event: SubmitEvent<HTMLFormElement>) => void {
    return (event: SubmitEvent<HTMLFormElement>): void => {
      if (!form.checkValidity()) return;
      event.preventDefault();

      const row = modal.row;
      if (!row) throw new Error('Row nicht gefunden');
      const table = row instanceof Row ? row.CustomTable : row;

      const selectedEwtRef = form.querySelector<HTMLSelectElement>('#ewtRefSelect')?.value || undefined;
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

      const values: IDatenN = {
        _id: row instanceof Row ? row.cells._id : undefined,
        EWT: selectedEwtRef,
        Tag: dayjs(form.querySelector<HTMLInputElement>('#Tag')?.value ?? 0).format('DD.MM.YYYY'),
        Beginn: form.querySelector<HTMLInputElement>('#Beginn')?.value ?? '',
        Ende: form.querySelector<HTMLInputElement>('#Ende')?.value ?? '',
        Auftragsnummer: form.querySelector<HTMLInputElement>('#Auftragsnummer')?.value ?? '',
        Zulagen,
        zulagenAnzeigeN: formatNebengeldZulagen(Zulagen),
      };

      const hasDuplicateDay = table.rows.array.some(existingRow => {
        if (existingRow._state === 'deleted') return false;
        if (row instanceof Row && existingRow === row) return false;
        return existingRow.cells.Tag === values.Tag;
      });

      if (hasDuplicateDay) {
        createSnackBar({
          message: 'Nebenbezug<br/>Für diesen Tag existiert bereits ein Eintrag.',
          status: 'warning',
          timeout: 4000,
          fixed: true,
        });
        return;
      }

      const limitErrors = validateZulagenMonatsgrenze(table.rows.array, values, row instanceof Row ? row : undefined);
      if (limitErrors.length > 0) {
        createSnackBar({
          message: limitErrors.join('<br/>'),
          status: 'warning',
          timeout: 8000,
          fixed: true,
        });
        return;
      }

      if (row instanceof Row) row.val(values);
      else row.rows.add(values);

      schliesseModal();
      persistNebengeldTableData(table);
    };
  }
}
