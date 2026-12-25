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
import mergeVisibleResourceRows from '@/shared/lib/ressource/mergeVisibleResourceRows';

type Ewt = { _id?: string; Tag: string; Schicht: string; beginE: string; endeE: string };

const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-02T10:00:00.000Z';

function tabelle(rows: Ewt[]) {
  document.body.innerHTML = '';
  const el = document.createElement('table');
  el.id = 'tableE';
  document.body.appendChild(el);
  return createCustomTable<Ewt>('tableE', { columns: [{ name: 'Tag', title: 'Tag' }], rows });
}

/** Backend, das den gesendeten Stand mit `updatedAt` zurueckgibt; `waehrendRequest` laeuft vor der Antwort. */
function backend(updatedAt: string, waehrendRequest: () => void = () => undefined) {
  mockEwtBulk.mockImplementation(
    async (bulk: {
      create: (Record<string, unknown> & { clientRequestId: string })[];
      update: (Record<string, unknown> & { _id: string })[];
    }) => {
      waehrendRequest();
      return {
        created: bulk.create.map(item => ({ ...item, _id: `id-${String(item.Tag)}`, User: 'u', updatedAt })),
        updated: bulk.update.map(item => ({ ...item, User: 'u', updatedAt })),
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

describe('Basisstand (updatedAt) nach dem Speichern', () => {
  beforeEach(() => {
    Storage.set('Benutzer', 'x');
    Storage.set('Monat', 10);
    Storage.set('Jahr', 2026);
    Storage.set('dataE', []);
    mockEwtBulk.mockReset();
  });

  it('uebernimmt updatedAt der Antwort fuer neu angelegte Zeilen', async () => {
    const table = tabelle([]);
    table.rows.add({ Tag: '2026-10-21', Schicht: 'T', beginE: '07:00', endeE: '15:45' });
    expect(table.rows.array[0]._updatedAt).toBeUndefined();
    backend(T2);

    await flushAll();

    expect(table.rows.array[0]._updatedAt).toBe(T2);
  });

  it('erneuert updatedAt einer geaenderten Zeile', async () => {
    const table = tabelle([{ _id: 'e1', Tag: '2026-10-19', Schicht: 'T', beginE: '07:00', endeE: '15:45' }]);
    table.rows.setBaselines(new Map([['e1', T1]]));
    const row = table.rows.array[0];
    row.val({ ...row.cells, Schicht: 'N' });
    backend(T2);

    await flushAll();

    expect(row._updatedAt).toBe(T2);
  });

  it('erneuert updatedAt auch fuer eine Zeile, die waehrend des Speicherns weiter bearbeitet wurde', async () => {
    const table = tabelle([{ _id: 'e1', Tag: '2026-10-19', Schicht: 'T', beginE: '07:00', endeE: '15:45' }]);
    table.rows.setBaselines(new Map([['e1', T1]]));
    const row = table.rows.array[0];
    row.val({ ...row.cells, Schicht: 'SP' });
    backend(T2, () => row.val({ ...row.cells, Schicht: 'N' }));

    await flushAll();

    // Eigene Eingabe bleibt offen (`modified`, Zellen unveraendert) -- aber der Server hat jetzt Stand T2, sonst
    // erschiene der eigene Speichervorgang beim naechsten Laden als fremde Aenderung.
    expect(row._state).toBe('modified');
    expect(row.cells.Schicht).toBe('N');
    expect(row._updatedAt).toBe(T2);
  });

  it('ueberlebt Speichern und Neuladen aus dem Storage (__updatedAt)', () => {
    const table = tabelle([{ _id: 'e1', Tag: '2026-10-19', Schicht: 'T', beginE: '07:00', endeE: '15:45' }]);
    table.rows.setBaselines(new Map([['e1', T1]]));
    const row = table.rows.array[0];
    row.val({ ...row.cells, Schicht: 'N' });

    const gespeichert = mergeVisibleResourceRows('EWT', table) as unknown as Record<string, unknown>[];
    expect(gespeichert[0]).toMatchObject({ __localState: 'modified', __updatedAt: T1, Schicht: 'N' });

    const neu = tabelle([]);
    neu.rows.load(gespeichert as never);
    expect(neu.rows.array[0]._updatedAt).toBe(T1);
    expect(neu.rows.array[0]._state).toBe('modified');
    expect((neu.rows.array[0].cells as Record<string, unknown>).__updatedAt).toBeUndefined();
  });
});
