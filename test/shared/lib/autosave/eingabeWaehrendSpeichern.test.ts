import { beforeEach, describe, expect, it, vi } from 'bun:test';
import '@/app/features';
import { createCustomTable } from '@/shared/ui/custom-table/CustomTable';

const { mockEwtBulk } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  mockEwtBulk: vi.fn(),
}));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: vi.fn() }));

import { ewtApi } from '@/features/ewt/model/backend';
Object.assign(ewtApi, { bulk: mockEwtBulk });

import Storage from '@/shared/lib/storage/Storage';
import { flushAll } from '@/shared/lib/autosave/autoSave';

type Ewt = { _id?: string; Tag: string; Schicht: string; beginE: string; endeE: string };

function tabelle(rows: Ewt[]) {
  document.body.innerHTML = '';
  const el = document.createElement('table');
  el.id = 'tableE';
  document.body.appendChild(el);
  return createCustomTable<Ewt>('tableE', { columns: [{ name: 'Tag', title: 'Tag' }], rows });
}

/** Backend, das den gesendeten Stand zurückgibt; `waehrendRequest` läuft zwischen Senden und Antwort. */
function backend(waehrendRequest: () => void) {
  mockEwtBulk.mockImplementation(
    async (bulk: {
      create: (Record<string, unknown> & { clientRequestId: string })[];
      update: (Record<string, unknown> & { _id: string })[];
    }) => {
      waehrendRequest();
      const created = bulk.create.map(item => ({ ...item, _id: `id-${String(item.Tag)}`, User: 'u' }));
      return {
        created,
        updated: bulk.update.map(item => ({ ...item, User: 'u' })),
        deleted: [],
        createdReferences: bulk.create.map(item => ({
          _id: `id-${String(item.Tag)}`,
          clientRequestId: item.clientRequestId,
        })),
        errors: [],
      };
    },
  );
}

describe('Eingabe während eines laufenden Speicherns', () => {
  beforeEach(() => {
    Storage.set('Benutzer', 'x');
    Storage.set('Monat', 10);
    Storage.set('Jahr', 2026);
    Storage.set('dataE', []);
    mockEwtBulk.mockReset();
  });

  it('behält die Änderung an einer geänderten Zeile und lässt sie `modified`', async () => {
    const table = tabelle([{ _id: 'e1', Tag: '2026-10-19', Schicht: 'T', beginE: '07:00', endeE: '15:45' }]);
    const row = table.rows.array[0];
    row.val({ ...row.cells, Schicht: 'SP' });

    backend(() => {
      // Nutzer ändert die Zeile, während der Request läuft.
      row.val({ ...row.cells, Schicht: 'N' });
    });

    await flushAll();

    expect(row.cells.Schicht).toBe('N');
    expect(row._state).toBe('modified');
    expect(table.rows.getChanges(false).update).toHaveLength(1);
  });

  it('behält die Änderung an einer neu angelegten Zeile: _id wird übernommen, Zeile bleibt `modified`', async () => {
    const table = tabelle([]);
    table.rows.add({ Tag: '2026-10-21', Schicht: 'T', beginE: '07:00', endeE: '15:45' });
    const row = table.rows.array[0];

    backend(() => {
      row.val({ ...row.cells, Schicht: 'N' });
    });

    await flushAll();

    expect(row._id).toBe('id-2026-10-21');
    expect(row.cells.Schicht).toBe('N');
    expect(row._state).toBe('modified');
    expect(table.rows.getChanges(false).update).toHaveLength(1);
  });

  it('setzt unveränderte Zeilen weiterhin auf `unchanged`', async () => {
    const table = tabelle([]);
    table.rows.add({ Tag: '2026-10-21', Schicht: 'T', beginE: '07:00', endeE: '15:45' });
    backend(() => undefined);

    await flushAll();

    expect(table.rows.array[0]._state).toBe('unchanged');
    expect(table.rows.array[0]._id).toBe('id-2026-10-21');
  });
});
