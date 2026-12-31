import { beforeEach, describe, expect, it, vi } from 'bun:test';

import { createCustomTable, type CustomTableTypes } from '@/shared/ui/custom-table/CustomTable';
import type { CustomHTMLTableElement, IDatenBE, IDatenBZ } from '@/types';

vi.mock('@/shared/lib/autosave/autoSave', () => ({ flushResource: vi.fn(), scheduleAutoSave: vi.fn() }));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: vi.fn() }));

import submitBereitschaftsEinsatz from '@/features/ber/model/submitBereitschaftsEinsatz';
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
  return { result, aenderungen: tableBZ.instance.rows.getChanges() };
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

  it('sendet bei einer Lücke ohne Grenze nur die Verlängerung des ersten Zeitraums', async () => {
    const zeitraeume = [
      bz('2025-04-12T09:00', '2025-04-12T12:00', 'bz1'),
      bz('2025-04-12T14:00', '2025-04-12T23:00', 'bz2'),
    ];

    const { result, aenderungen } = await speichern(zeitraeume, { ZeitVon: '11:00', ZeitBis: '16:00' });

    expect(result).toBe(true);
    expect(aenderungen.create).toEqual([]);
    expect(aenderungen.delete).toEqual([]);
    expect(aenderungen.update).toEqual([expect.objectContaining({ _id: 'bz1', Ende: iso('2025-04-12T14:00') })]);
    expect((Storage.get<IDatenBZ[]>('dataBZ', { default: [] }) ?? []).map(row => row._id)).toEqual(['bz1', 'bz2']);
  });
});
