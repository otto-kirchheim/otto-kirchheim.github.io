import { beforeEach, describe, expect, it, vi } from 'bun:test';
import type { IDatenBZ } from '@/shared/types';
import Storage from '@/shared/lib/storage/Storage';
import { VorgabenUMock } from '@test/mockData';

const { apiLoadYearMock, apiBulkMock } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  apiLoadYearMock: vi.fn(),
  apiBulkMock: vi.fn(),
}));

vi.mock('@/features/ber/model/backend', () => ({
  bereitschaftszeitraumApi: { loadYear: apiLoadYearMock, bulk: apiBulkMock },
}));
vi.mock('@/shared/lib/ressource/tableToArray', () => ({ default: () => [] }));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: vi.fn() }));

import submitBereitschaftsZeiten from '@/features/ber/model/submitBereitschaftsZeiten';

type TBulk = { create: IDatenBZ[]; update: IDatenBZ[] };

/** Zeitraum ab 31.12.2026 mit Nachtschichten bis `ende` eintragen. */
async function eintragen(ende: string): Promise<void> {
  const modal = document.createElement('div');
  for (const [id, value] of Object.entries({
    bA: '2026-12-31',
    bAT: '15:45',
    bE: ende,
    bET: '07:00',
    nA: '2027-01-03',
    nAT: '19:45',
    nE: ende,
    nET: '06:15',
  }))
    modal.appendChild(Object.assign(document.createElement('input'), { id, value }));
  modal.appendChild(Object.assign(document.createElement('input'), { id: 'nacht', type: 'checkbox', checked: true }));
  const table = { instance: { rows: { load: vi.fn(), setFilter: vi.fn() }, drawRows: vi.fn() } };
  await submitBereitschaftsZeiten(modal as never, table as never);
}

const ueberschneiden = (a: IDatenBZ, b: IDatenBZ): boolean =>
  new Date(String(a.Beginn)) < new Date(String(b.Ende)) && new Date(String(b.Beginn)) < new Date(String(a.Ende));

describe('submitBereitschaftsZeiten: Jahreswechsel mit echter Berechnung', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    Storage.set('VorgabenU', VorgabenUMock);
    Storage.set('Monat', 12);
    Storage.set('Jahr', 2026);
    Storage.set('dataBZ', []);
    apiBulkMock.mockResolvedValue({ errors: [] });
  });

  it('erneutes, laengeres Eintragen ueberschneidet keine vorhandene Januar-Zeile', async () => {
    apiLoadYearMock.mockResolvedValue({ data: [] });
    await eintragen('2027-01-04');
    const vorhanden = (apiBulkMock.mock.calls[0][0] as TBulk).create.map((row, i) => ({ ...row, _id: `id${i}` }));
    expect(vorhanden.length).toBeGreaterThan(2);

    apiBulkMock.mockClear();
    Storage.set('dataBZ', []);
    apiLoadYearMock.mockResolvedValue({ data: structuredClone(vorhanden) });
    await eintragen('2027-01-07');

    const { create, update } = apiBulkMock.mock.calls[0][0] as TBulk;
    expect(create.length).toBeGreaterThan(0);
    const stand = vorhanden.map(row => update.find(u => u._id === row._id) ?? row);
    const alle = [...stand, ...create];
    const kollisionen = alle.filter((row, i) => alle.some((other, j) => j > i && ueberschneiden(row, other)));
    expect(kollisionen).toEqual([]);
  });

  it('sendet nach einem Benutzerwechsel während des Ladens nichts', async () => {
    apiLoadYearMock.mockImplementation(async () => {
      Storage.set('actAsUserId', 'anderer');
      return { data: [] };
    });

    await eintragen('2027-01-07');

    expect(apiBulkMock).not.toHaveBeenCalled();
    expect(Storage.get<IDatenBZ[]>('dataBZ', true)).toEqual([]);
  });

  it('derselbe Zeitraum ein zweites Mal sendet nichts an den Server', async () => {
    apiLoadYearMock.mockResolvedValue({ data: [] });
    await eintragen('2027-01-07');
    const vorhanden = (apiBulkMock.mock.calls[0][0] as TBulk).create.map((row, i) => ({ ...row, _id: `id${i}` }));

    apiBulkMock.mockClear();
    Storage.set('dataBZ', []);
    apiLoadYearMock.mockResolvedValue({ data: structuredClone(vorhanden) });
    await eintragen('2027-01-07');

    expect(apiBulkMock).not.toHaveBeenCalled();
  });
});
