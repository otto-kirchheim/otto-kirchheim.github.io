import { beforeEach, describe, expect, it, vi } from 'bun:test';

import '@/app/features';
import type { IDatenN } from '@/shared/types';
import Storage from '@/shared/lib/storage/Storage';

const { tableToArrayMock, publishDataChangedMock } = (
  vi as typeof vi & { hoisted: <T>(factory: () => T) => T }
).hoisted(() => ({
  tableToArrayMock: vi.fn(),
  publishDataChangedMock: vi.fn(),
}));

vi.mock('@/shared/lib/ressource/tableToArray', () => ({
  default: tableToArrayMock,
}));

vi.mock('@/shared/lib/events/appEvents', () => ({ onEvent: vi.fn(), publishEvent: publishDataChangedMock }));

import { persistNebengeldTableData } from '@/features/ez/model';

function createData(Tag: string): IDatenN {
  return {
    Tag,
    Beginn: '08:00',
    Ende: '10:00',
    Auftragsnummer: '',
  };
}

function createTableMock(rows: IDatenN[]) {
  const tableRows = rows.map(row => ({ cells: row, _state: 'unchanged' as const }));

  return {
    getRows: vi.fn(() => tableRows),
    drawRows: vi.fn(),
    rows: {
      array: tableRows,
      getFilteredRows: vi.fn(() => tableRows),
    },
  } as unknown as Parameters<typeof persistNebengeldTableData>[0];
}

describe('persistNebengeldTableData', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('aktualisiert dataN aus den sichtbaren Tabellenzeilen und triggert Berechnung', () => {
    const dataN: IDatenN[] = [createData('2026-03-10')];
    const newRows = [createData('2026-03-11')];

    Storage.set('Jahr', 2026);
    Storage.set('Monat', 3);
    Storage.set('dataN', dataN);

    const ftMock = createTableMock(newRows);
    const result = persistNebengeldTableData(ftMock);

    expect(result).toEqual(newRows.map(row => ({ ...row, __localState: 'unchanged' })));
    expect(Storage.get<IDatenN[]>('dataN', { check: true })).toEqual(
      newRows.map(row => ({ ...row, __localState: 'unchanged' })),
    );
    expect(publishDataChangedMock).toHaveBeenCalledTimes(1);
  });

  it('behält andere Monate, wenn nur der ausgewählte Monat neu persistiert wird', () => {
    const marchEntry = createData('2026-03-10');
    const aprilEntry = createData('2026-04-10');
    const updatedAprilRows = [createData('2026-04-20')];

    Storage.set('Jahr', 2026);
    Storage.set('Monat', 4);
    Storage.set('dataN', [marchEntry, aprilEntry]);

    const ftMock = createTableMock(updatedAprilRows);
    const result = persistNebengeldTableData(ftMock);

    // marchEntry ist eine bereits gespeicherte, unveränderte Zeile aus einem anderen Monat (preservedRows) —
    // wird unverändert übernommen, während die aktive April-Zeile frisch über toStorage serialisiert wird.
    const expected = [marchEntry, { ...updatedAprilRows[0], __localState: 'unchanged' }];
    expect(result).toEqual(expected);
    expect(Storage.get<IDatenN[]>('dataN', { check: true })).toEqual(expected);
  });
});
