import { beforeEach, describe, expect, it, vi } from 'bun:test';

import { createCustomTable, type CustomTableTypes } from '@/shared/ui/custom-table/CustomTable';
import type { CustomHTMLTableElement, IDatenBE, IDatenBZ } from '@/types';

vi.mock('@/shared/lib/autosave/autoSave', () => ({ flushResource: vi.fn(), scheduleAutoSave: vi.fn() }));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: vi.fn() }));

import { bereitschaftszeitraumApi } from '@/features/ber/model/backend';
import submitBereitschaftsEinsatz from '@/features/ber/model/submitBereitschaftsEinsatz';
import { sendBulk } from '@/shared/lib/autosave/savePipeline';
import Storage from '@/shared/lib/storage/Storage';
import '@/app/features';

const iso = (lokal: string): string => new Date(lokal).toISOString();

const bz = (von: string, bis: string, _id?: string): IDatenBZ =>
  ({ Beginn: iso(von), Ende: iso(bis), Pause: 0, ...(_id ? { _id } : {}) }) as IDatenBZ;

function tabelle<T extends CustomTableTypes>(id: string, spalten: string[], rows: T[]): CustomHTMLTableElement<T> {
  const element = document.createElement('table') as CustomHTMLTableElement<T>;
  element.id = id;
  document.body.appendChild(element);
  element.instance = createCustomTable<T>(id, { columns: spalten.map(name => ({ name, title: name })), rows });
  return element;
}

function modal(werte: Record<string, string>): HTMLDivElement {
  const div = document.createElement('div');
  const felder = { Datum: '2025-04-12', SAPNR: '1', LRE: 'LRE 2', privatkm: '0', ...werte };
  for (const [id, value] of Object.entries(felder)) {
    const feld = document.createElement(id === 'LRE' ? 'select' : 'input');
    if (id === 'LRE') feld.appendChild(Object.assign(document.createElement('option'), { value }));
    feld.id = id;
    feld.value = value;
    div.appendChild(feld);
  }
  const berZeit = document.createElement('input');
  Object.assign(berZeit, { id: 'berZeit', type: 'checkbox', checked: true });
  div.appendChild(berZeit);
  return div;
}

async function speichern(zeitraeume: IDatenBZ[], werte: Record<string, string>) {
  Storage.set('dataBZ', zeitraeume);
  const tableBE = tabelle<IDatenBE>('tableBE', ['Tag', 'Beginn', 'Ende', 'LRE'], []);
  const tableBZ = tabelle<IDatenBZ>('tableBZ', ['Beginn', 'Ende', 'Pause'], zeitraeume);
  const result = await submitBereitschaftsEinsatz(modal(werte), tableBE, tableBZ);
  return { result, aenderungen: tableBZ.instance.rows.getChanges(), tableBZ: tableBZ.instance };
}

describe('submitBereitschaftsEinsatz mit echter Tabelle: was an den Server ginge', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    Storage.set('Benutzer', 'test');
    Storage.set('Monat', 4);
    Storage.set('Jahr', 2025);
  });

  it('erweitert von drei ungesendeten Zeiträumen nur den betroffenen', async () => {
    const zeitraeume = [
      bz('2025-04-12T09:00', '2025-04-12T12:00'),
      bz('2025-04-03T09:00', '2025-04-03T20:00'),
      bz('2025-04-05T09:00', '2025-04-05T20:00'),
    ];

    const { result, aenderungen } = await speichern(zeitraeume, { ZeitVon: '11:00', ZeitBis: '14:00' });

    expect(result).toBe(true);
    expect(aenderungen.update).toEqual([]);
    expect(aenderungen.delete).toEqual([]);
    expect(aenderungen.create.map(row => [row.Beginn, row.Ende])).toEqual([
      [iso('2025-04-12T09:00'), iso('2025-04-12T14:00')],
      [iso('2025-04-03T09:00'), iso('2025-04-03T20:00')],
      [iso('2025-04-05T09:00'), iso('2025-04-05T20:00')],
    ]);
  });

  const luecke = (id1?: string, id2?: string): IDatenBZ[] => [
    bz('2025-04-12T09:00', '2025-04-12T12:00', id1),
    bz('2025-04-12T14:00', '2025-04-12T23:00', id2),
  ];
  const einsatz = { ZeitVon: '11:00', ZeitBis: '16:00' };
  const stand = () => Storage.get<IDatenBZ[]>('dataBZ', { default: [] }).map(row => [row._id, row.__localState]);
  const zeiten = (rows: IDatenBZ[]) => rows.map(row => [row._id, row.Beginn, row.Ende]);
  const ganz = [iso('2025-04-12T09:00'), iso('2025-04-12T23:00')];

  it('verschmelzt eine Lücke ohne Grenze: ein Update, ein Löschen, beides im Storage vorgemerkt', async () => {
    const { result, aenderungen } = await speichern(luecke('bz1', 'bz2'), einsatz);

    expect(result).toBe(true);
    expect(aenderungen.create).toEqual([]);
    expect(zeiten(aenderungen.update)).toEqual([['bz1', ...ganz]]);
    expect(aenderungen.delete).toEqual(['bz2']);
    expect(stand()).toEqual([
      ['bz1', 'modified'],
      ['bz2', 'deleted'],
    ]);
  });

  it('legt aus zwei ungesendeten Zeiträumen einen an', async () => {
    const { aenderungen } = await speichern(luecke(), einsatz);

    expect(zeiten(aenderungen.create)).toEqual([[undefined, ...ganz]]);
    expect(aenderungen.update).toEqual([]);
    expect(aenderungen.delete).toEqual([]);
  });

  it('behält den gesendeten Zeitraum, wenn nur der hintere schon auf dem Server ist', async () => {
    const { aenderungen } = await speichern(luecke(undefined, 'bz2'), einsatz);

    expect(aenderungen.create).toEqual([]);
    expect(zeiten(aenderungen.update)).toEqual([['bz2', ...ganz]]);
    expect(aenderungen.delete).toEqual([]);
  });

  it('legt ohne Zeitraum auch den Teil in der Arbeitszeit an: zwei neue, getrennt um 08:00', async () => {
    Storage.set('VorgabenU', {
      Arbeitszeit: {
        frueh: { aktiv: true, default: { beginn: '07:00', ende: '15:45', pause: 30 } },
        spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
        nacht: { aktiv: false, default: { beginn: '19:45', ende: '06:15', pause: 45 } },
        sonder: { aktiv: false, beginn: '20:15', ende: '07:00', pause: 20 },
        fahrzeit: '00:00',
      },
      Pers: { Bundesland: 'HE' },
    } as never);

    // Di 15.04.2025, Frühschicht ab 07:00.
    const { aenderungen } = await speichern([], { Datum: '2025-04-15', ZeitVon: '06:00', ZeitBis: '09:00' });

    expect(aenderungen.create.map(row => [row.Beginn, row.Ende])).toEqual([
      [iso('2025-04-15T06:00'), iso('2025-04-15T08:00')],
      [iso('2025-04-15T08:00'), iso('2025-04-15T09:00')],
    ]);
    expect(aenderungen.update).toEqual([]);
    expect(aenderungen.delete).toEqual([]);
  });

  it('verdoppelt beim Anlegen keinen Zeitraum des Folgemonats, den der Einsatz umschließt', async () => {
    Storage.set('Monat', 3);
    Storage.set('VorgabenU', {
      Arbeitszeit: {
        frueh: { aktiv: true, default: { beginn: '07:00', ende: '15:45', pause: 30 } },
        spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
        nacht: { aktiv: false, default: { beginn: '19:45', ende: '06:15', pause: 45 } },
        sonder: { aktiv: false, beginn: '20:15', ende: '07:00', pause: 20 },
        fahrzeit: '00:00',
      },
      Pers: { Bundesland: 'HE' },
    } as never);
    const mitte = bz('2025-04-01T00:00', '2025-04-01T08:00', 'mitte');

    const { aenderungen } = await speichern([mitte], { Datum: '2025-03-31', ZeitVon: '22:00', ZeitBis: '09:00' });

    expect(aenderungen.create.map(row => [row.Beginn, row.Ende])).toEqual([
      [iso('2025-03-31T22:00'), iso('2025-04-01T00:00')],
      [iso('2025-04-01T08:00'), iso('2025-04-01T09:00')],
    ]);
    expect(aenderungen.update).toEqual([]);
  });

  it('sendet einen beim Anlegen vergrößerten Zeitraum als Änderung', async () => {
    Storage.set('VorgabenU', {
      Arbeitszeit: {
        frueh: { aktiv: true, default: { beginn: '07:00', ende: '15:45', pause: 30 } },
        spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
        nacht: { aktiv: false, default: { beginn: '19:45', ende: '06:15', pause: 45 } },
        sonder: { aktiv: false, beginn: '20:15', ende: '07:00', pause: 20 },
        fahrzeit: '00:00',
      },
      Pers: { Bundesland: 'HE' },
    } as never);

    // Sa 12.04.2025: der vorhandene Zeitraum liegt mitten im Einsatz.
    const { aenderungen } = await speichern([bz('2025-04-12T06:30', '2025-04-12T07:30', 'bz1')], {
      ZeitVon: '06:00',
      ZeitBis: '09:00',
    });

    expect(zeiten(aenderungen.update)).toEqual([['bz1', iso('2025-04-12T06:00'), iso('2025-04-12T08:00')]]);
  });

  it('schickt Löschen und Verlängern zusammen, auch wenn ein früherer Monat noch offen ist', async () => {
    const bulk = vi
      .spyOn(bereitschaftszeitraumApi, 'bulk')
      .mockResolvedValue({ created: [], updated: [], deleted: [], createdReferences: [], errors: [] });
    const maerz = bz('2025-03-03T09:00', '2025-03-03T20:00');
    const { tableBZ, aenderungen } = await speichern([maerz, ...luecke('bz1', 'bz2')], einsatz);

    await sendBulk('BZ', tableBZ as never, aenderungen as never, 4, 2025);

    expect(bulk.mock.calls.map(([request, monat]) => [monat, request.update.length, request.delete])).toEqual([
      [3, 0, []],
      [4, 1, ['bz2']],
    ]);
    bulk.mockRestore();
  });
});
