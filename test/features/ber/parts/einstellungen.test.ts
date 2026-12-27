import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test';

import einstellungen from '@/features/ber/parts/einstellungen';
import Storage from '@/shared/lib/storage/Storage';
import { CustomTable } from '@/shared/ui/custom-table/CustomTable';
import { VorgabenUMock } from '@test/mockData';

describe('Bereitschaft-Einstellungen read()', () => {
  beforeEach(() => {
    localStorage.clear();
    const table = document.createElement('table');
    table.id = 'tableVE';
    const instance = Object.assign(Object.create(CustomTable.prototype), {
      rows: { load: vi.fn(), array: [] },
    });
    Object.assign(table, { instance });
    document.body.appendChild(table);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('behaelt den Zeitstempel von VorgabenU beim Befuellen der Tabelle', () => {
    Storage.setWithTimestamp('VorgabenU', VorgabenUMock, 1234);

    einstellungen.read?.(VorgabenUMock);

    expect(Storage.getTimestamp('VorgabenU')).toBe(1234);
  });
});
