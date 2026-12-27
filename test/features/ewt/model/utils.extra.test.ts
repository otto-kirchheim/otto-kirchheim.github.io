import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test';

import '@/app/features';
import { createCustomTable } from '@/shared/ui/custom-table/CustomTable';
import type { CustomTable, Row } from '@/shared/ui/custom-table/CustomTable';
import type { IDatenEWT, IVorgabenU } from '@/shared/types';
import EditorModalEWT from '@/features/ewt/ui/createEditorModalEWT';
import calculateBuchungstagEwt from '@/features/ewt/model/calculateBuchungstagEwt';
import clearEwtZeiten from '@/features/ewt/model/clearEwtZeiten';
import getEwtEditorDate from '@/features/ewt/model/getEwtEditorDate';
import getEwtWindow from '@/features/ewt/model/getEwtWindow';
import setNaechsterEwtTag from '@/features/ewt/model/setNaechsterEwtTag';
import Storage from '@/shared/lib/storage/Storage';

const { createSnackBarMock } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  createSnackBarMock: vi.fn(),
}));

vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({
  createSnackBar: createSnackBarMock,
}));

function createRow(day: number): IDatenEWT {
  const dayString = String(day).padStart(2, '0');
  return {
    Tag: `2026-03-${dayString}`,
    Buchungstag: `2026-03-${dayString}`,
    Einsatzort: 'Ort',
    Schicht: 'T',
    abWE: '',
    ab1E: '',
    anEE: '',
    beginE: '',
    endeE: '',
    abEE: '',
    an1E: '',
    anWE: '',
    berechnen: true,
  };
}

function createVorgabenU(): IVorgabenU {
  return {
    Arbeitszeit: {
      frueh: {
        aktiv: true,
        default: { beginn: '07:00', ende: '15:00', pause: 30 },
        overrides: { 5: { ende: '14:00', pause: 0 } },
      },
      spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
      nacht: { aktiv: false, default: { beginn: '22:00', ende: '06:00', pause: 45 } },
      sonder: { aktiv: false, beginn: '08:00', ende: '12:00', pause: 20 },
      fahrzeit: '00:30',
    },
    Fahrzeit: [
      { key: 'Ort', value: '00:10' },
      { key: 'Fulda', value: '00:10' },
    ],
    Pers: { Vorname: 'Max', Nachname: 'Mustermann', TB: 'Beamter' },
  } as unknown as IVorgabenU;
}

function createEditorTable(rows: IDatenEWT[]): CustomTable<IDatenEWT> {
  document.body.innerHTML = '<div id="modal" class="modal"></div><table id="tableE"></table>';

  return createCustomTable<IDatenEWT>('tableE', {
    columns: [
      { name: 'Tag', title: 'Tag' },
      { name: 'Buchungstag', title: 'Buchungstag' },
      { name: 'Einsatzort', title: 'Einsatzort' },
      { name: 'Schicht', title: 'Schicht' },
      { name: 'abWE', title: 'Ab Wohnung' },
      { name: 'ab1E', title: 'Ab 1.Tgk.-St.' },
      { name: 'anEE', title: 'An Einsatzort' },
      { name: 'beginE', title: 'Arbeitszeit Von' },
      { name: 'endeE', title: 'Arbeitszeit Bis' },
      { name: 'abEE', title: 'Ab Einsatzort' },
      { name: 'an1E', title: 'An 1.Tgk.-St.' },
      { name: 'anWE', title: 'An Wohnung' },
      { name: 'berechnen', title: 'Berechnen?' },
    ],
    rows,
    sorting: { enabled: false },
  });
}

describe('EWT utils extra', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    createSnackBarMock.mockReset();
    Storage.set('Jahr', 2026);
    Storage.set('Monat', 3);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('clearZeiten leert alle Zeitfelder im Modal', () => {
    document.body.innerHTML = `
      <div id="modal-root">
        <input id="abWE" value="1" />
        <input id="ab1E" value="2" />
        <input id="anEE" value="3" />
        <input id="beginE" value="4" />
        <input id="endeE" value="5" />
        <input id="abEE" value="6" />
        <input id="an1E" value="7" />
        <input id="anWE" value="8" />
      </div>
    `;

    const modal = document.querySelector<HTMLDivElement>('#modal-root');
    if (!modal) throw new Error('modal not found');

    clearEwtZeiten(modal as never);

    expect(modal.querySelector<HTMLInputElement>('#abWE')?.value).toBe('');
    expect(modal.querySelector<HTMLInputElement>('#ab1E')?.value).toBe('');
    expect(modal.querySelector<HTMLInputElement>('#anEE')?.value).toBe('');
    expect(modal.querySelector<HTMLInputElement>('#beginE')?.value).toBe('');
    expect(modal.querySelector<HTMLInputElement>('#endeE')?.value).toBe('');
    expect(modal.querySelector<HTMLInputElement>('#abEE')?.value).toBe('');
    expect(modal.querySelector<HTMLInputElement>('#an1E')?.value).toBe('');
    expect(modal.querySelector<HTMLInputElement>('#anWE')?.value).toBe('');
  });

  it('naechsterTag setzt den naechsten freien Tag', () => {
    document.body.innerHTML = `<input id="Tag" max="2026-03-31" value="2026-03-01" />`;

    setNaechsterEwtTag(1, [createRow(2), createRow(3)]);

    expect(document.querySelector<HTMLInputElement>('#Tag')?.value).toBe('2026-03-04');
  });

  it('naechsterTag ignoriert Eintraege aus anderen Monaten', () => {
    document.body.innerHTML = `<input id="Tag" max="2026-03-31" value="2026-03-01" />`;

    setNaechsterEwtTag(1, [createRow(2), { ...createRow(3), Tag: '2026-04-03' }]);

    expect(document.querySelector<HTMLInputElement>('#Tag')?.value).toBe('2026-03-03');
  });

  it('naechsterTag nutzt bei leerem tag den maximal vorhandenen Tag', () => {
    document.body.innerHTML = `<input id="Tag" max="2026-03-31" value="2026-03-21" />`;

    setNaechsterEwtTag('', [createRow(20), createRow(21)]);

    expect(document.querySelector<HTMLInputElement>('#Tag')?.value).toBe('2026-03-22');
  });

  it('naechsterTag klemmt tag=0 auf 0 und setzt den ersten freien Tag', () => {
    // tag=0 → Number.isFinite(0)=true → currentTag=0 → 0<1 → currentTag=0 (line 31 coverage)
    // Loop: currentTag becomes 1 (0+1), day 1 is free → Tag.value = 2026-03-01
    document.body.innerHTML = `<input id="Tag" value="2026-03-01" />`;

    setNaechsterEwtTag(0, []);

    expect(document.querySelector<HTMLInputElement>('#Tag')?.value).toBe('2026-03-01');
  });

  it('setzt bei N-Schichten den Buchungstag auf den Folgetag, wenn der laengere Anteil nach Mitternacht liegt', () => {
    const result = calculateBuchungstagEwt({
      Tag: '2026-03-20',
      Einsatzort: 'Mühlbach',
      Schicht: 'N',
      abWE: '19:25',
      ab1E: '20:30',
      anEE: '20:50',
      beginE: '19:45',
      endeE: '06:15',
      abEE: '05:10',
      an1E: '05:30',
      anWE: '06:35',
      berechnen: true,
    });

    expect(result).toBe('2026-03-21');
  });

  it('nutzt beim Bearbeiten das echte Tag statt den aktiven Monatsfilter', () => {
    const datum = getEwtEditorDate({ Tag: '2026-03-31' }, 2026, 3);

    expect(datum.format('YYYY-MM-DD')).toBe('2026-03-31');
  });

  it('berechnet im Editor vor dem Speichern fehlende EWT-Zeiten automatisch', () => {
    Storage.set('VorgabenU', createVorgabenU());
    Storage.set('VorgabenGeld', { 1: {}, 3: {} } as never);

    const table = createEditorTable([
      {
        ...createRow(10),
        Tag: '2026-03-10',
        Einsatzort: 'Fulda',
        Schicht: 'T',
        berechnen: true,
      },
    ]);
    const existingRow = table.rows.array[0];
    if (!existingRow) throw new Error('row not found');

    EditorModalEWT(existingRow, 'EWT bearbeiten');

    const form = document.querySelector<HTMLFormElement>('#modal form');
    if (!form) throw new Error('form not found');

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(existingRow.cells.beginE).toBe('07:00');
    expect(existingRow.cells.endeE).toBe('15:00');
    expect(existingRow.cells.Buchungstag).toBe('2026-03-10');
  });

  it('nutzt bei Nachtschichten den echten Starttag fuer das Ueberschneidungsfenster', () => {
    const window = getEwtWindow({
      Tag: '2026-03-20',
      Buchungstag: '2026-03-21',
      Einsatzort: 'Mühlbach',
      Schicht: 'N',
      abWE: '19:25',
      ab1E: '20:30',
      anEE: '20:50',
      beginE: '19:45',
      endeE: '06:15',
      abEE: '05:10',
      an1E: '05:30',
      anWE: '06:35',
      berechnen: true,
    });

    expect(window?.start.format('YYYY-MM-DD HH:mm')).toBe('2026-03-20 19:45');
    expect(window?.end.format('YYYY-MM-DD HH:mm')).toBe('2026-03-21 06:15');
  });

  it('naechsterTag wirft Fehler und sperrt Speichern wenn kein freier Tag vorhanden ist', () => {
    document.body.innerHTML = `
      <input id="Tag" max="2026-03-03" value="2026-03-01" />
      <div id="modal">
        <div>
          <form>
            <div class="db-dialog-footer">
              <button class="db-button" data-variant="brand">Speichern</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const alleTage = Array.from({ length: 31 }, (_, index) => createRow(index + 1));

    expect(() => setNaechsterEwtTag(1, alleTage)).toThrow('Alle Tage im Monat sind bereits belegt');

    const saveButton = document.querySelector<HTMLButtonElement>(
      '#modal .db-dialog-footer > button[data-variant="brand"]',
    );
    expect(saveButton?.getAttribute('disabled')).toBe('true');
    expect(createSnackBarMock).toHaveBeenCalledTimes(1);
  });

  it('naechsterTag wirft Fehler wenn das Eingabefeld fehlt', () => {
    expect(() => setNaechsterEwtTag(1, [])).toThrow('Eingabefeld für Tag nicht gefunden');
  });

  it('versteckt den Buchungstag-Hinweis wenn das Tag-Feld im Editor geleert wird', () => {
    Storage.set('VorgabenU', createVorgabenU());
    Storage.set('VorgabenGeld', { 1: {}, 3: {} } as never);

    const table = createEditorTable([
      {
        ...createRow(10),
        Tag: '2026-03-10',
        Einsatzort: 'Fulda',
        Schicht: 'T',
        berechnen: true,
      },
    ]);
    const existingRow = table.rows.array[0];
    if (!existingRow) throw new Error('row not found');

    EditorModalEWT(existingRow, 'EWT bearbeiten');

    const form = document.querySelector<HTMLFormElement>('#modal form');
    if (!form) throw new Error('form not found');
    const tagInput = form.querySelector<HTMLInputElement>('#Tag');
    if (!tagInput) throw new Error('Tag nicht gefunden');

    tagInput.value = '';
    tagInput.dispatchEvent(new Event('change', { bubbles: true }));

    const hinweis = document.querySelector<HTMLDivElement>('#buchungstagHinweisEdit');
    expect(hinweis?.hidden).toBe(true);
  });

  it('zeigt den abweichenden Buchungstag bei einer Nachtschicht mit Tagesübertrag an', () => {
    Storage.set('VorgabenU', createVorgabenU());
    Storage.set('VorgabenGeld', { 1: {}, 3: {} } as never);

    const table = createEditorTable([
      {
        ...createRow(20),
        Tag: '2026-03-20',
        Einsatzort: 'Mühlbach',
        Schicht: 'N',
        abWE: '19:25',
        ab1E: '20:30',
        anEE: '20:50',
        beginE: '19:45',
        endeE: '06:15',
        abEE: '05:10',
        an1E: '05:30',
        anWE: '06:35',
        berechnen: false,
      },
    ]);
    const existingRow = table.rows.array[0];
    if (!existingRow) throw new Error('row not found');

    EditorModalEWT(existingRow, 'EWT bearbeiten');

    const hinweis = document.querySelector<HTMLDivElement>('#buchungstagHinweisEdit');
    const hinweisInput = document.querySelector<HTMLInputElement>('#Buchungstag');

    expect(hinweis?.hidden).toBe(false);
    expect(hinweisInput?.value).toBe('2026-03-21');
  });

  it('zeigt die Validierungsmeldung erneut an wenn ein fehlerhaftes Zeitfeld fokussiert wird', () => {
    Storage.set('VorgabenU', createVorgabenU());
    Storage.set('VorgabenGeld', { 1: {}, 3: {} } as never);

    const table = createEditorTable([
      {
        ...createRow(10),
        Tag: '2026-03-10',
        Einsatzort: 'Fulda',
        Schicht: 'T',
        berechnen: true,
      },
    ]);
    const existingRow = table.rows.array[0];
    if (!existingRow) throw new Error('row not found');

    EditorModalEWT(existingRow, 'EWT bearbeiten');

    const form = document.querySelector<HTMLFormElement>('#modal form');
    if (!form) throw new Error('form not found');
    const abWEInput = form.querySelector<HTMLInputElement>('#abWE');
    if (!abWEInput) throw new Error('abWE nicht gefunden');

    // Kein Fehlerzustand -> Guard bricht sofort ab (kein Fehler, kein Aufruf von reportValidity).
    expect(() => abWEInput.dispatchEvent(new Event('focus', { bubbles: true }))).not.toThrow();

    // Fehlerzustand gesetzt, aber keine Validierungsmeldung -> Guard bricht ebenfalls ab.
    abWEInput.setAttribute('data-custom-validity', 'invalid');
    expect(() => abWEInput.dispatchEvent(new Event('click', { bubbles: true }))).not.toThrow();

    // Fehlerzustand mit Meldung -> reportValidity() wird aufgerufen.
    abWEInput.setCustomValidity('Fehlerhafte Zeit');
    const reportValiditySpy = vi.spyOn(abWEInput, 'reportValidity');
    abWEInput.dispatchEvent(new Event('focus', { bubbles: true }));

    expect(reportValiditySpy).toHaveBeenCalledTimes(1);
  });

  it('markiert fehlerhafte Zeitfelder beim Speichern und bricht den Submit ab', () => {
    Storage.set('VorgabenU', createVorgabenU());
    Storage.set('VorgabenGeld', { 1: {}, 3: {} } as never);

    const table = createEditorTable([
      {
        ...createRow(15),
        Tag: '2026-03-15',
        Einsatzort: 'Fulda',
        Schicht: 'T',
        beginE: '10:00',
        endeE: '09:00',
        berechnen: false,
      },
    ]);
    const existingRow = table.rows.array[0];
    if (!existingRow) throw new Error('row not found');

    EditorModalEWT(existingRow, 'EWT bearbeiten');

    const form = document.querySelector<HTMLFormElement>('#modal form');
    if (!form) throw new Error('form not found');

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    const beginEInput = form.querySelector<HTMLInputElement>('#beginE');
    const endeEInput = form.querySelector<HTMLInputElement>('#endeE');
    const endeEFeedback = form.querySelector<HTMLDivElement>('#zeitfehler-endeE');

    expect(beginEInput?.getAttribute('data-custom-validity')).toBe('invalid');
    expect(endeEInput?.getAttribute('data-custom-validity')).toBe('invalid');
    expect(endeEFeedback?.textContent).toContain('Muss nach "Arbeitszeit Von" liegen.');
    // Speichern wurde verhindert: der ursprüngliche Tag im Datensatz ist unverändert.
    expect(existingRow.cells.Tag).toBe('2026-03-15');
  });

  const tagesschicht = (werte: Partial<IDatenEWT> = {}): IDatenEWT => ({
    ...createRow(12),
    Tag: '2026-03-12',
    Einsatzort: 'Fulda',
    Schicht: 'T',
    abWE: '06:30',
    ab1E: '07:10',
    anEE: '07:20',
    beginE: '07:00',
    endeE: '15:00',
    abEE: '14:40',
    an1E: '14:50',
    anWE: '15:30',
    berechnen: false,
    ...werte,
  });

  function bearbeiteUndSpeichere(rows: IDatenEWT[], waehrendOffen?: (row: Row<IDatenEWT>) => void): Row<IDatenEWT> {
    Storage.set('VorgabenU', createVorgabenU());
    Storage.set('VorgabenGeld', { 1: {}, 3: {} } as never);
    Storage.set('Benutzer', { id: 'user-1' } as never);
    Storage.set('dataE', rows as never);

    const table = createEditorTable(rows);
    const row = table.rows.array[0];
    if (!row) throw new Error('row not found');
    EditorModalEWT(row, 'EWT bearbeiten');
    waehrendOffen?.(row);

    const form = document.querySelector<HTMLFormElement>('#modal form');
    if (!form) throw new Error('form not found');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return row;
  }

  const ueberschneidung = expect.objectContaining({ message: expect.stringContaining('Zeitüberschneidung') });

  it('zeigt eine Warnung bei Zeitüberschneidung mit einem anderen EWT-Eintrag und bricht den Submit ab', () => {
    const andere = tagesschicht({ beginE: '08:00', endeE: '16:00' });

    bearbeiteUndSpeichere([tagesschicht(), andere]);

    expect(createSnackBarMock).toHaveBeenCalledWith(ueberschneidung);
  });

  it('meldet bei einer noch nicht gespeicherten Zeile keine Ueberschneidung mit sich selbst', () => {
    bearbeiteUndSpeichere([tagesschicht()]);

    expect(createSnackBarMock).not.toHaveBeenCalledWith(ueberschneidung);
  });

  it('behaelt eine Id, die erst bei offenem Dialog vergeben wurde', () => {
    const row = bearbeiteUndSpeichere([tagesschicht()], offen => {
      offen.cells = { ...offen.cells, _id: 'neu-vom-server' };
      offen._id = 'neu-vom-server';
    });

    expect(createSnackBarMock).not.toHaveBeenCalledWith(ueberschneidung);
    expect(row.cells._id).toBe('neu-vom-server');
    expect(Storage.get<IDatenEWT[]>('dataE', true)[0]?._id).toBe('neu-vom-server');
  });

  it('meldet statt zu werfen, wenn die Tabelle bei offenem Dialog neu geladen wurde', () => {
    bearbeiteUndSpeichere([tagesschicht()], offen => offen.CustomTable.rows.load([tagesschicht()]));

    expect(createSnackBarMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('neu geladen') }),
    );
    expect(createSnackBarMock).not.toHaveBeenCalledWith(ueberschneidung);
  });

  it('erkennt einen identischen Eintrag beim Speichern und verhindert das Duplizieren', () => {
    Storage.set('VorgabenU', createVorgabenU());
    Storage.set('VorgabenGeld', { 1: {}, 3: {} } as never);

    const sharedValues = {
      Tag: '2026-03-12',
      Buchungstag: '2026-03-12',
      Einsatzort: 'Fulda',
      Schicht: 'T',
      abWE: '06:30',
      ab1E: '07:10',
      anEE: '07:20',
      beginE: '07:00',
      endeE: '15:00',
      abEE: '14:40',
      an1E: '14:50',
      anWE: '15:30',
      berechnen: false,
    };

    const table = createEditorTable([
      { ...sharedValues, _id: 'row-a' },
      { ...sharedValues, _id: 'row-b' },
    ]);
    const existingRow = table.rows.array[0];
    if (!existingRow) throw new Error('row not found');

    EditorModalEWT(existingRow, 'EWT bearbeiten');

    const form = document.querySelector<HTMLFormElement>('#modal form');
    if (!form) throw new Error('form not found');

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(createSnackBarMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('identischer Eintrag'),
        status: 'warning',
      }),
    );
    expect(existingRow.cells.Tag).toBe('2026-03-12');
  });

  it('reaktiviert beim Neuanlegen eine zum Löschen vorgemerkte, zeitlich überschneidende Zeile statt eine zweite anzulegen', () => {
    Storage.set('VorgabenU', createVorgabenU());
    Storage.set('VorgabenGeld', { 1: {}, 3: {} } as never);
    Storage.set('Benutzer', { id: 'user-1' } as never);
    Storage.set('dataE', []);

    const table = createEditorTable([
      {
        ...createRow(12),
        Tag: '2026-03-12',
        Einsatzort: 'Fulda',
        Schicht: 'T',
        beginE: '08:00',
        endeE: '16:00',
        berechnen: false,
        _id: 'old-ewt-id',
      },
    ]);

    const oldRow = table.rows.array[0];
    if (!oldRow) throw new Error('row not found');
    oldRow.deleteRow();
    expect(oldRow.isDeleted).toBe(true);

    EditorModalEWT(table, 'EWT hinzufügen');

    const form = document.querySelector<HTMLFormElement>('#modal form');
    if (!form) throw new Error('form not found');

    const tagInput = form.querySelector<HTMLInputElement>('#Tag');
    const eOrtSelect = form.querySelector<HTMLSelectElement>('#Einsatzort');
    const berechnenInput = form.querySelector<HTMLInputElement>('#berechnen');
    const beginEInput = form.querySelector<HTMLInputElement>('#beginE');
    const endeEInput = form.querySelector<HTMLInputElement>('#endeE');
    if (!tagInput || !eOrtSelect || !berechnenInput || !beginEInput || !endeEInput) {
      throw new Error('input not found');
    }

    tagInput.value = '2026-03-12';
    eOrtSelect.value = 'Fulda';
    berechnenInput.checked = false;
    beginEInput.value = '10:00';
    endeEInput.value = '18:00';

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(createSnackBarMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('Zeitüberschneidung') }),
    );
    // Keine zweite Zeile angelegt: die geloeschte Zeile wurde reaktiviert und ueberschrieben.
    expect(table.rows.array).toHaveLength(1);
    const reactivated = table.rows.array[0];
    expect(reactivated).toBe(oldRow);
    expect(reactivated._id).toBe('old-ewt-id');
    expect(reactivated._state as string).toBe('modified');
    expect(reactivated.cells.beginE).toBe('10:00');
    expect(reactivated.cells.endeE).toBe('18:00');
  });
});
