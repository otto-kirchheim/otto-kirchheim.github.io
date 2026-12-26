import { beforeEach, describe, expect, it, vi } from 'bun:test';
import type { IDatenEWT, IDatenN } from '@/shared/types';
import Storage from '@/shared/lib/storage/Storage';

const { mockPublishEvent } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  mockPublishEvent: vi.fn(),
}));

vi.mock('@/shared/lib/events/appEvents', () => ({ publishEvent: mockPublishEvent }));

import syncNebengeldTimesFromEwtRows from '@/features/ez/model/syncEwtToNeben';

function makeEwt(overrides: Partial<IDatenEWT> & { _id: string }): IDatenEWT {
  const { _id, ...rest } = overrides;
  return {
    _id,
    Tag: '2026-03-01',
    Einsatzort: '',
    Schicht: 'T',
    abWE: '06:00',
    ab1E: '06:00',
    anEE: '14:00',
    beginE: overrides.beginE ?? '06:00',
    endeE: overrides.endeE ?? '14:00',
    abEE: '14:00',
    an1E: '14:00',
    anWE: '14:00',
    berechnen: false,
    ...rest,
  };
}

function makeN(overrides: Partial<IDatenN>): IDatenN {
  return {
    Tag: '2026-03-01',
    Beginn: '06:00',
    Ende: '14:00',
    Auftragsnummer: '',
    ...overrides,
  };
}

function mountTableN(rows: (IDatenN & { _state?: string })[]) {
  const el = document.createElement('table');
  el.id = 'tableN';
  const tableRows = rows.map(r => ({
    _state: r._state ?? 'unchanged',
    cells: { ...r } as IDatenN,
    _originalCells: { ...r } as IDatenN,
  }));
  // Spiegelt `Rows.ts`s `patchCellsAsModified()`: deleted überspringen, `unchanged` -> `modified`
  // markieren -- gleiche Semantik wie die echte Klasse, auf diesem Fake.
  const patchCellsAsModified = (transform: (row: (typeof tableRows)[number]) => IDatenN | null): boolean => {
    let changed = false;
    for (const row of tableRows) {
      if (row._state === 'deleted') continue;
      const next = transform(row);
      if (next === null) continue;
      row.cells = next;
      if (row._state === 'unchanged') row._state = 'modified';
      changed = true;
    }
    return changed;
  };
  const instance = { rows: { array: tableRows, patchCellsAsModified }, drawRows: vi.fn() };
  (el as HTMLTableElement & { instance: typeof instance }).instance = instance;
  document.body.appendChild(el);
  return instance;
}

describe('syncNebengeldTimesFromEwtRows', () => {
  beforeEach(() => {
    localStorage.clear();
    mockPublishEvent.mockReset();
  });

  it('does nothing when updatedEwtRows is empty', () => {
    const setSpied = vi.spyOn(Storage, 'set');
    syncNebengeldTimesFromEwtRows([]);
    expect(setSpied).not.toHaveBeenCalled();
    expect(mockPublishEvent).not.toHaveBeenCalled();
  });

  it('does nothing when no N items have an EWT', () => {
    Storage.set('dataN', [makeN({ Tag: '2026-03-01' })]);
    const setSpied = vi.spyOn(Storage, 'set');

    syncNebengeldTimesFromEwtRows([makeEwt({ _id: 'ewt-1', beginE: '08:00', endeE: '16:00' })]);

    expect(setSpied).not.toHaveBeenCalled();
    expect(mockPublishEvent).not.toHaveBeenCalled();
  });

  it('does nothing when begin/Ende already match the EWT values', () => {
    Storage.set('dataN', [makeN({ EWT: 'ewt-1', Beginn: '08:00', Ende: '16:00' })]);
    const setSpied = vi.spyOn(Storage, 'set');

    syncNebengeldTimesFromEwtRows([makeEwt({ _id: 'ewt-1', beginE: '08:00', endeE: '16:00' })]);

    expect(setSpied).not.toHaveBeenCalled();
  });

  it('updates Storage when EWT times changed and #tableN is absent', () => {
    const nItem = makeN({ _id: 'n-1', EWT: 'ewt-1', Beginn: '06:00', Ende: '14:00' });
    Storage.set('dataN', [nItem]);

    syncNebengeldTimesFromEwtRows([makeEwt({ _id: 'ewt-1', beginE: '08:00', endeE: '16:00' })]);

    const stored = Storage.get<IDatenN[]>('dataN', { default: [] });
    expect(stored[0].Beginn).toBe('08:00');
    expect(stored[0].Ende).toBe('16:00');
    expect(mockPublishEvent).not.toHaveBeenCalled(); // no table → no event
  });

  it('updates Storage AND live table rows, calls drawRows and publishes event', () => {
    const nItem = makeN({ _id: 'n-1', EWT: 'ewt-1', Beginn: '06:00', Ende: '14:00' });
    Storage.set('dataN', [nItem]);
    const instance = mountTableN([{ ...nItem, _state: 'unchanged' } as IDatenN & { _state: string }]);

    syncNebengeldTimesFromEwtRows([makeEwt({ _id: 'ewt-1', beginE: '08:00', endeE: '16:00' })]);

    const stored = Storage.get<IDatenN[]>('dataN', { default: [] });
    expect(stored[0].Beginn).toBe('08:00');
    expect(stored[0].Ende).toBe('16:00');

    expect(instance.rows.array[0].cells.Beginn).toBe('08:00');
    expect(instance.rows.array[0].cells.Ende).toBe('16:00');
    expect(instance.rows.array[0]._state).toBe('modified');
    expect(instance.drawRows).toHaveBeenCalled();
    expect(mockPublishEvent).toHaveBeenCalledWith('data:changed', { resource: 'N', action: 'update' });
  });

  it('skips deleted table rows', () => {
    const nItem = makeN({ _id: 'n-1', EWT: 'ewt-1', Beginn: '06:00', Ende: '14:00' });
    Storage.set('dataN', [nItem]);
    const instance = mountTableN([{ ...nItem, _state: 'deleted' } as IDatenN & { _state: string }]);

    syncNebengeldTimesFromEwtRows([makeEwt({ _id: 'ewt-1', beginE: '08:00', endeE: '16:00' })]);

    // Storage updated, but live row stays unchanged (deleted)
    expect(instance.rows.array[0]._state).toBe('deleted');
    expect(instance.drawRows).not.toHaveBeenCalled();
    // Storage was updated; event NOT fired (tableChanged = false)
    expect(mockPublishEvent).not.toHaveBeenCalled();
  });

  it('ignores EWT rows without _id', () => {
    const nItem = makeN({ EWT: 'ewt-1', Beginn: '06:00', Ende: '14:00' });
    Storage.set('dataN', [nItem]);
    const setSpied = vi.spyOn(Storage, 'set');

    const ewtNoId: IDatenEWT = makeEwt({ _id: '' as unknown as string, beginE: '08:00', endeE: '16:00' });
    delete (ewtNoId as Partial<IDatenEWT>)._id;
    syncNebengeldTimesFromEwtRows([ewtNoId]);

    expect(setSpied).not.toHaveBeenCalled();
  });
});

describe('EWT-Tag ohne Zeiten', () => {
  beforeEach(() => localStorage.clear());

  it('laesst die verknuepften Werte stehen', () => {
    Storage.set('dataN', [makeN({ EWT: 'ewt-1' })]);

    syncNebengeldTimesFromEwtRows([makeEwt({ _id: 'ewt-1', beginE: '', endeE: '' })]);

    expect(Storage.get<IDatenN[]>('dataN', true)[0]).toMatchObject({ Beginn: '06:00', Ende: '14:00' });
  });
});
