import { DBButton, DBInfotext } from '@db-ux/react-core-components';
import { createRef, type SubmitEvent } from 'react';

import { Row } from '@/shared/ui/custom-table/CustomTable';
import type { CustomTable } from '@/shared/ui/custom-table/CustomTable';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import MyCheckbox from '@/shared/ui/form/MyCheckbox';
import MyFormModal from '@/shared/ui/modal/MyFormModal';
import MyInput from '@/shared/ui/form/MyInput';
import MyModalBody from '@/shared/ui/modal/MyModalBody';
import MySelect from '@/shared/ui/form/MySelect';
import showModal, { schliesseModal } from '@/shared/ui/modal/showModal';
import type { CustomHTMLDivElement, IDatenEWT, IVorgabenU } from '@/types';
import { default as Storage } from '@/shared/lib/storage/Storage';
import dayjs from '@/shared/lib/date/configDayjs';

/**
 * Baut die Schicht-Optionen aus den Vorgaben; Früh ist immer vorhanden und vorausgewählt, Spät, Nacht
 * und Sonder nur, wenn aktiviert. Ein abweichendes Freitagsende der Frühschicht steht im Label.
 *
 * @param vorgabenU - Persönliche Vorgaben mit den Arbeitszeiten je Schicht.
 * @returns Optionsliste für `MySelect`.
 */
function buildSchichtOptionen(vorgabenU: IVorgabenU): { value: string; text: string; selected?: boolean }[] {
  const { Arbeitszeit: aZ } = vorgabenU;
  const freitagEnde = aZ.frueh.overrides?.[5]?.ende;
  const fruehLabel = freitagEnde
    ? `Früh | ${aZ.frueh.default.beginn}–${aZ.frueh.default.ende} / Fr: ${freitagEnde}`
    : `Früh | ${aZ.frueh.default.beginn}–${aZ.frueh.default.ende}`;

  return [
    { value: 'T', text: fruehLabel, selected: true },
    ...(aZ.spaet.aktiv ? [{ value: 'SP', text: `Spät | ${aZ.spaet.default.beginn}–${aZ.spaet.default.ende}` }] : []),
    ...(aZ.nacht.aktiv ? [{ value: 'N', text: `Nacht | ${aZ.nacht.default.beginn}–${aZ.nacht.default.ende}` }] : []),
    ...(aZ.sonder.aktiv ? [{ value: 'S', text: `Sonder | ${aZ.sonder.beginn}–${aZ.sonder.ende}` }] : []),
  ];
}
import {
  calculateBuchungstagEwt,
  calculateEwtEintraege,
  clearEwtZeiten,
  getEwtDaten,
  getEwtEditorDate,
  getEwtWindow,
  persistEwtTableData,
  validateEwtZeitenReihenfolge,
} from '../model';

/**
 * Pfeilzeile zwischen den Zeitgruppen (Hinfahrt runter, Rueckfahrt hoch), optional mit mittiger Beschriftung.
 *
 * @param props - `titel`: Beschriftung in der Mitte (z. B. "Wohnung").
 */
const ZeitPfeile = ({ titel }: { titel?: string }) => (
  <div className="zeit-pfeile">
    <div>
      <span className="db-icon db-font-size-sm" data-icon="arrow_down" />
    </div>
    <div>
      <span className="db-icon db-font-size-sm" data-icon="arrow_up" />
    </div>
    {titel && (
      <DBInfotext showIcon={false} className="zeit-pfeile__titel">
        <strong>{titel}</strong>
      </DBInfotext>
    )}
  </div>
);

/**
 * Zentrierte Gruppenueberschrift ueber zwei Zeitfeldern.
 *
 * @param props - `children`: Text der Ueberschrift.
 */
const ZeitKopf = ({ children }: { children: string }) => (
  <DBInfotext showIcon={false} className="zeit-kopf">
    <strong>{children}</strong>
  </DBInfotext>
);

const ZEITFELDER = ['abWE', 'beginE', 'ab1E', 'anEE', 'abEE', 'an1E', 'endeE', 'anWE'] as const;
/**
 * Liefert die Id des Fehlertext-Elements zu einem Zeitfeld.
 *
 * @param feld - Zeitfeld.
 * @returns Id `zeitfehler-<feld>`.
 */
const getZeitfehlerElementId = (feld: (typeof ZEITFELDER)[number]): string => `zeitfehler-${feld}`;

/**
 * Erzeugt ein Zeit-Eingabefeld für eine Spalte, bei einer Zeile mit deren Wert vorbelegt.
 *
 * @param row - Tabelle (Neuanlage) oder Zeile (Bearbeiten).
 * @param columnName - Spaltenname, aus dem Id und Beschriftung stammen.
 * @returns Das `MyInput`-Element.
 * @throws {Error} Wenn die Spalte nicht existiert.
 */
const createTimeElement = (row: CustomTable<IDatenEWT> | Row<IDatenEWT>, columnName: string) => {
  const column = row.columns.array.find(column => column.name === columnName);
  if (!column) throw Error(`Spalte ${columnName} nicht gefunden`);
  return (
    <MyInput
      divClass="sp-6"
      type="time"
      id={column.name}
      name={column.title}
      value={row instanceof Row ? (row.cells[column.name]?.toString() ?? '') : ''}
      invalidFeedbackId={getZeitfehlerElementId(column.name as (typeof ZEITFELDER)[number])}
    >
      {column.title}
    </MyInput>
  );
};

/**
 * Öffnet das Modal zum Bearbeiten (Zeile) bzw. Anlegen (Tabelle) eines EWT-Eintrags. Beim Speichern
 * werden fehlende Zeiten berechnet, die Zeitreihenfolge, Überschneidungen mit anderen Einträgen und
 * exakte Duplikate geprüft und die Tabelle persistiert.
 *
 * @param row - Zu bearbeitende Zeile oder Tabelle für einen neuen Eintrag.
 * @param titel - Modal-Titel.
 * @throws {Error} Wenn die Formular-Referenz nach dem Rendern nicht gesetzt ist.
 */
export default function EditorModalEWT(row: CustomTable<IDatenEWT> | Row<IDatenEWT>, titel: string): void {
  const ref = createRef<HTMLFormElement>();
  const buchungstagHinweisRef = createRef<HTMLDivElement>();
  const buchungstagHinweisTextRef = createRef<HTMLInputElement>();

  const vorgabenU: IVorgabenU = Storage.get('VorgabenU', { check: true });

  const Monat: number = Storage.get<number>('Monat', { check: true }) - 1;
  const Jahr: number = Storage.get<number>('Jahr', { check: true });
  const rowCells = row instanceof Row ? row.cells : undefined;

  const datum = getEwtEditorDate(rowCells, Jahr, Monat);
  const initialBuchungstagInputValue = dayjs(rowCells?.Buchungstag || datum).format('YYYY-MM-DD');

  const customButtons =
    row instanceof Row ? (
      <DBButton
        key="Zeitenloeschen"
        type="button"
        variant="filled"
        data-color="critical"
        onClick={() => clearEwtZeiten(modal)}
      >
        Zeiten löschen
      </DBButton>
    ) : undefined;

  const modal: CustomHTMLDivElement<IDatenEWT> = showModal(
    <MyFormModal
      myRef={ref}
      title={titel}
      submitText={row instanceof Row ? 'Speichern' : undefined}
      helpContext={row instanceof Row ? 'modal.ewtEintrag.edit' : 'modal.ewtEintrag.add'}
      errorMessage={row instanceof Row && row.isError ? (row._errorMessage ?? undefined) : undefined}
      customButtons={[customButtons]}
      onSubmit={onSubmit()}
    >
      <MyModalBody>
        <MyInput
          divClass="sp-12 sp-sm-5"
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

        <div ref={buchungstagHinweisRef} id="buchungstagHinweisEdit" className="sp-sm-6" hidden>
          <MyInput
            myRef={buchungstagHinweisTextRef}
            disabled
            type="date"
            id="Buchungstag"
            name={row.columns.array.find(column => column.name === 'Buchungstag')?.title ?? 'Buchungstag'}
            value={initialBuchungstagInputValue}
          >
            {row.columns.array.find(column => column.name === 'Buchungstag')?.title ?? 'Buchungstag'}
          </MyInput>
        </div>
        <MySelect
          className="sp-sm-7"
          id="Einsatzort"
          title={row.columns.array.find(column => column.name === 'Einsatzort')?.title ?? 'Einsatzort'}
          value={row instanceof Row ? row.cells['Einsatzort'].toString() : undefined}
          options={[
            { text: '', selected: true },
            ...vorgabenU.Fahrzeit.map(ort => {
              return {
                value: ort.key,
                text: ort.key,
              };
            }),
          ]}
        />
        <MySelect
          className="sp-sm-7"
          required
          id={'Schicht'}
          title={row.columns.array.find(column => column.name === 'Schicht')?.title ?? 'Schicht'}
          value={row instanceof Row ? row.cells['Schicht'].toString() : undefined}
          options={buildSchichtOptionen(vorgabenU)}
        />
        <div className="sp-sm-4">
          <MyCheckbox id={'berechnen'} checked={row instanceof Row ? row.cells['berechnen'] : true}>
            {row.columns.array.find(column => column.name === 'berechnen')?.title ?? 'Berechnen?'}
          </MyCheckbox>
        </div>

        <ZeitPfeile titel="Wohnung" />
        {createTimeElement(row, 'abWE')}
        {createTimeElement(row, 'anWE')}

        <ZeitKopf>Arbeitszeit</ZeitKopf>
        {createTimeElement(row, 'beginE')}
        {createTimeElement(row, 'endeE')}

        <ZeitKopf>1. Tätigkeitsstätte</ZeitKopf>
        {createTimeElement(row, 'ab1E')}
        {createTimeElement(row, 'an1E')}

        <ZeitKopf>Einsatzort</ZeitKopf>
        {createTimeElement(row, 'anEE')}
        {createTimeElement(row, 'abEE')}

        <ZeitPfeile />
      </MyModalBody>
    </MyFormModal>,
  );

  if (ref.current === null) throw new Error('referenz nicht gesetzt');
  const form = ref.current;

  /**
   * Liest das Formular aus, berechnet fehlende Zeiten und den Buchungstag.
   *
   * @returns Der vollständige EWT-Eintrag aus den aktuellen Formularwerten.
   */
  const getFormValues = (): IDatenEWT => {
    let values: IDatenEWT = {
      // Beim Absenden frisch lesen: AutoSave kann die Id erst bei offenem Dialog vergeben haben.
      _id: row instanceof Row && row.CustomTable.rows.array.includes(row) ? row.cells._id : rowCells?._id,
      Tag: form.querySelector<HTMLInputElement>('#Tag')?.value ?? '',
      Buchungstag: '',
      Einsatzort: form.querySelector<HTMLInputElement>('#Einsatzort')?.value ?? '',
      Schicht: form.querySelector<HTMLInputElement>('#Schicht')?.value ?? '',
      abWE: form.querySelector<HTMLInputElement>('#abWE')?.value ?? '',
      ab1E: form.querySelector<HTMLInputElement>('#ab1E')?.value ?? '',
      anEE: form.querySelector<HTMLInputElement>('#anEE')?.value ?? '',
      beginE: form.querySelector<HTMLInputElement>('#beginE')?.value ?? '',
      endeE: form.querySelector<HTMLInputElement>('#endeE')?.value ?? '',
      abEE: form.querySelector<HTMLInputElement>('#abEE')?.value ?? '',
      an1E: form.querySelector<HTMLInputElement>('#an1E')?.value ?? '',
      anWE: form.querySelector<HTMLInputElement>('#anWE')?.value ?? '',
      berechnen: form.querySelector<HTMLInputElement>('#berechnen')?.checked ?? true,
    };

    const calculatedValues = calculateEwtEintraege(vorgabenU, [{ ...values }])[0];
    if (calculatedValues) {
      values = { ...calculatedValues };
    }

    values.Buchungstag = calculateBuchungstagEwt(values);
    return values;
  };

  /** Zeigt das Buchungstag-Feld nur, wenn der berechnete Buchungstag vom Tag abweicht. */
  const updateBuchungstagAnzeige = (): void => {
    if (!buchungstagHinweisRef.current) return;

    const tag = form.querySelector<HTMLInputElement>('#Tag')?.value ?? '';
    if (!tag) {
      buchungstagHinweisRef.current.hidden = true;
      return;
    }

    const values = getFormValues();
    const istGleich = dayjs(values.Buchungstag).isSame(dayjs(values.Tag), 'day');

    if (istGleich) {
      buchungstagHinweisRef.current.hidden = true;
      return;
    }

    if (buchungstagHinweisTextRef.current) {
      buchungstagHinweisTextRef.current.value = dayjs(values.Buchungstag).format('YYYY-MM-DD');
    }
    buchungstagHinweisRef.current.hidden = false;
  };

  /** Setzt die Validierungsfehler aller Zeitfelder zurück. */
  const clearZeitfehler = (): void => {
    ZEITFELDER.forEach(feld => {
      const input = form.querySelector<HTMLInputElement>(`#${feld}`);
      const feedback = form.querySelector<HTMLDivElement>(`#${getZeitfehlerElementId(feld)}`);
      if (!input) return;
      input.setCustomValidity('');
      input.removeAttribute('data-custom-validity');
      if (feedback) feedback.textContent = '';
    });
  };

  /**
   * Zeigt die Fehlermeldung eines als ungültig markierten Zeitfelds bei Klick/Fokus erneut an.
   *
   * @param event - Click- oder Focus-Event des Zeitfelds.
   */
  const showZeitfehlerPopup = (event: Event): void => {
    const input = event.currentTarget as HTMLInputElement | null;
    if (!input) return;
    if (input.getAttribute('data-custom-validity') !== 'invalid') return;
    if (!input.validationMessage) return;
    input.reportValidity();
  };

  ZEITFELDER.forEach(feld => {
    const input = form.querySelector<HTMLInputElement>(`#${feld}`);
    if (!input) return;
    input.addEventListener('input', clearZeitfehler);
    input.addEventListener('change', clearZeitfehler);
    input.addEventListener('click', showZeitfehlerPopup);
    input.addEventListener('focus', showZeitfehlerPopup);
    input.addEventListener('input', updateBuchungstagAnzeige);
    input.addEventListener('change', updateBuchungstagAnzeige);
  });

  ['Tag', 'Einsatzort', 'Schicht', 'berechnen'].forEach(fieldId => {
    const input = form.querySelector<HTMLInputElement | HTMLSelectElement>(`#${fieldId}`);
    if (!input) return;
    input.addEventListener('change', updateBuchungstagAnzeige);
  });

  updateBuchungstagAnzeige();

  modal.row = row;

  /**
   * Erzeugt den Submit-Handler: validiert die Zeitreihenfolge, prüft auf Zeitüberschneidung und
   * exakte Duplikate, schreibt die Werte in die Zeile bzw. legt eine neue an (oder reaktiviert eine
   * gelöschte) und persistiert die Tabelle.
   *
   * @returns Submit-Handler des Formulars.
   */
  function onSubmit(): (event: SubmitEvent<HTMLFormElement>) => void {
    return (event: SubmitEvent<HTMLFormElement>): void => {
      event.preventDefault();
      clearZeitfehler();

      if (!form.checkValidity()) return;

      const row = modal.row;
      if (!row) throw new Error('Row nicht gefunden');
      const table: CustomTable<IDatenEWT> = row instanceof Row ? row.CustomTable : row;

      // Wurde die Tabelle bei offenem Dialog neu geladen, gibt es die Zeile nicht mehr.
      if (row instanceof Row && !table.rows.array.includes(row)) {
        createSnackBar({
          message: 'EWT<br/>Die Daten wurden neu geladen. Bitte den Dialog schließen und erneut öffnen.',
          status: 'warning',
          timeout: 6000,
          fixed: true,
        });
        return;
      }

      const values: IDatenEWT = getFormValues();

      const zeitFehler = validateEwtZeitenReihenfolge(values);
      if (zeitFehler && zeitFehler.length > 0) {
        console.log(JSON.stringify({ Fehler: zeitFehler, Values: values }));
        for (const fehler of zeitFehler) {
          const invalidInput = form.querySelector<HTMLInputElement>(`#${fehler.feld}`);
          const feedback = form.querySelector<HTMLDivElement>(`#${getZeitfehlerElementId(fehler.feld)}`);
          if (!invalidInput) continue;
          invalidInput.setCustomValidity(fehler.message);
          invalidInput.setAttribute('data-custom-validity', 'invalid');
          if (feedback) feedback.textContent = fehler.message;
        }

        const firstInvalidInput = form.querySelector<HTMLInputElement>(`#${zeitFehler[0].feld}`);
        if (firstInvalidInput) {
          firstInvalidInput.reportValidity();
          firstInvalidInput.focus();
        }
        return;
      }

      const currentWindow = getEwtWindow(values);
      // Beim Neuanlegen eine zum Löschen vorgemerkte, zeitlich überschneidende Zeile reaktivieren
      // (Update statt Delete+Create, wie in `addEwtTag.ts`); die ursprüngliche `_id` bleibt erhalten,
      // damit verknüpfte Nebengeld-/EA-Einträge (`EWT`-Referenz) nicht verwaisen.
      let deletedRowToReactivate: Row<IDatenEWT> | undefined;

      if (currentWindow) {
        // Die bearbeitete Zeile per Objekt ausnehmen: ungespeichert hat sie keine `_id` und traefe sich selbst.
        const andereZeilen = table.rows.array
          .filter(other => other !== row && other._state !== 'deleted')
          .map(other => other.cells);
        const conflictingEntry = getEwtDaten(andereZeilen).find(existing => {
          const existingWindow = getEwtWindow(existing);
          if (!existingWindow) return false;
          return currentWindow.start.isBefore(existingWindow.end) && existingWindow.start.isBefore(currentWindow.end);
        });

        if (conflictingEntry) {
          const schichtHinweis = ['N', 'BN'].includes(conflictingEntry.Schicht)
            ? ` (${conflictingEntry.Schicht}-Schicht beginnt am Vortag)`
            : '';
          createSnackBar({
            message: `EWT<br/>Zeitüberschneidung mit Tag ${dayjs(conflictingEntry.Tag).format('DD.MM.')}${schichtHinweis}.`,
            status: 'warning',
            timeout: 5000,
            fixed: true,
          });
          return;
        }

        if (!(row instanceof Row)) {
          deletedRowToReactivate = table.rows.array.find(existingRow => {
            if (existingRow._state !== 'deleted') return false;
            const existingWindow = getEwtWindow(existingRow.cells);
            if (!existingWindow) return false;
            return currentWindow.start.isBefore(existingWindow.end) && existingWindow.start.isBefore(currentWindow.end);
          });
        }
      }

      const hasExactDuplicate = table.rows.array.some(existingRow => {
        if (existingRow._state === 'deleted') return false;
        if (row instanceof Row && existingRow === row) return false;

        const existing = existingRow.cells;
        return (
          existing.Tag === values.Tag &&
          existing.Buchungstag === values.Buchungstag &&
          existing.Einsatzort === values.Einsatzort &&
          existing.Schicht === values.Schicht &&
          existing.abWE === values.abWE &&
          existing.ab1E === values.ab1E &&
          existing.anEE === values.anEE &&
          existing.beginE === values.beginE &&
          existing.endeE === values.endeE &&
          existing.abEE === values.abEE &&
          existing.an1E === values.an1E &&
          existing.anWE === values.anWE &&
          existing.berechnen === values.berechnen
        );
      });

      if (hasExactDuplicate) {
        createSnackBar({
          message: 'EWT<br/>Ein identischer Eintrag ist bereits vorhanden.',
          status: 'warning',
          timeout: 4000,
          fixed: true,
        });
        return;
      }

      if (row instanceof Row) row.val(values);
      else if (deletedRowToReactivate) {
        deletedRowToReactivate.undoDelete();
        deletedRowToReactivate.val(values);
      } else row.rows.add(values);

      schliesseModal();
      persistEwtTableData(table);
    };
  }
}
