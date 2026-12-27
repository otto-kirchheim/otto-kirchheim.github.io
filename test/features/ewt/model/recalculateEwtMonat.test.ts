import { beforeEach, describe, expect, it, vi } from 'bun:test';

import Storage from '@/shared/lib/storage/Storage';
import type { IDatenEWT } from '@/shared/types';

const {
  calculateEwtEintraegeMock,
  getEwtDatenMock,
  persistEwtTableDataMock,
  aktualisiereBerechnungMock,
  createSnackBarMock,
} = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  calculateEwtEintraegeMock: vi.fn(),
  getEwtDatenMock: vi.fn(),
  persistEwtTableDataMock: vi.fn(),
  aktualisiereBerechnungMock: vi.fn(),
  createSnackBarMock: vi.fn(),
}));

vi.mock('@/features/ewt/model', () => ({
  calculateEwtEintraege: calculateEwtEintraegeMock,
  getEwtDaten: getEwtDatenMock,
  persistEwtTableData: persistEwtTableDataMock,
}));

vi.mock('@/pages/berechnung', () => ({
  aktualisiereBerechnung: aktualisiereBerechnungMock,
}));

vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({
  createSnackBar: createSnackBarMock,
}));

import recalculateEwtMonat from '@/features/ewt/model/recalculateEwtMonat';

function createData(Tag: string, overrides: Partial<IDatenEWT> = {}): IDatenEWT {
  return {
    Tag,
    Buchungstag: Tag,
    Einsatzort: 'Fulda',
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
    ...overrides,
  };
}

describe('recalculateEwtMonat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Storage.set('Jahr', 2026);
  });

  it('behält beim Berechnen die restlichen Jahresdaten im Table-State', () => {
    const marchEntry = createData('2026-03-10');
    const aprilEntry = createData('2026-04-10');
    const recalculatedAprilEntry = createData('2026-04-10', { beginE: '07:00', endeE: '15:00' });

    getEwtDatenMock.mockImplementation((data?: IDatenEWT[], monat?: number, options?: { scope?: string }) => {
      if (options?.scope === 'all') return [marchEntry, aprilEntry];
      return Array.isArray(data)
        ? data.filter(item => item.Tag.startsWith(`2026-${String(monat).padStart(2, '0')}`))
        : [];
    });
    calculateEwtEintraegeMock.mockReturnValue([recalculatedAprilEntry]);

    const tableE = { rows: { load: vi.fn() } };

    recalculateEwtMonat({
      monat: 4,
      daten: [aprilEntry],
      vorgabenU: { Arbeitszeit: {}, Fahrzeit: [], Pers: {} } as never,
      tableE: tableE as never,
    });

    expect(tableE.rows.load).toHaveBeenCalledWith([marchEntry, recalculatedAprilEntry]);
    expect(persistEwtTableDataMock).toHaveBeenCalledTimes(1);
  });
});
