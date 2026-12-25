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
import { applyConflictToTables, buildUnterschiedeMessage } from '@/app/session/loadUserDaten.conflict';
import type { TStorageData } from '@/shared/lib/storage/Storage';

type Ewt = { _id?: string; Tag: string; Schicht: string; beginE: string; endeE: string };

const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-02T10:00:00.000Z';
const T3 = '2026-12-03T10:00:00.000Z';
const zeile = (_id: string, Tag: string, Schicht = 'T'): Ewt => ({
  _id,
  Tag,
  Schicht,
  beginE: '07:00',
  endeE: '15:45',
});

function tabelle(rows: Ewt[]) {
  document.body.innerHTML = '';
  const el = document.createElement('table');
  el.id = 'tableE';
  document.body.appendChild(el);
  return createCustomTable<Ewt>('tableE', { columns: [{ name: 'Tag', title: 'Tag' }], rows });
}

const monate = new Map<TStorageData, Set<number>>([['dataE', new Set([3])]]);

describe('Serverseitig geaenderte Zeilen im Abgleich (Basisstand)', () => {
  beforeEach(() => {
    Storage.set('Benutzer', 'x');
    Storage.set('Monat', 3);
    Storage.set('Jahr', 2026);
    Storage.set('dataE', []);
    mockEwtBulk.mockReset();
    mockEwtBulk.mockImplementation(async (bulk: { update: Ewt[]; delete: string[] }) => ({
      created: [],
      updated: bulk.update.map(u => ({ ...u, updatedAt: T3 })),
      deleted: bulk.delete,
      createdReferences: [],
      errors: [],
    }));
  });

  it('"Vergleichen": beschriftet die lokal geaenderte Zeile und sendet nichts', () => {
    const table = tabelle([zeile('b', '2026-03-03')]);
    table.rows.setBaselines(new Map([['b', T1]]));
    const row = table.rows.array[0];
    row.val({ ...row.cells, Schicht: 'N' });

    applyConflictToTables(
      { EWT: [{ ...zeile('b', '2026-03-03', 'SP'), __updatedAt: T2 }] } as never,
      monate,
      'markieren-zuerst',
    );

    expect(row._state).toBe('modified');
    expect(row.hinweis).toBe('Auf dem Server geändert');
    expect(mockEwtBulk).not.toHaveBeenCalled();
  });

  it('"Lokale behalten": die lokale Aenderung ueberschreibt den Server, die Beschriftung verschwindet', async () => {
    const table = tabelle([zeile('b', '2026-03-03')]);
    table.rows.setBaselines(new Map([['b', T1]]));
    const row = table.rows.array[0];
    row.val({ ...row.cells, Schicht: 'N' });

    applyConflictToTables(
      { EWT: [{ ...zeile('b', '2026-03-03', 'SP'), __updatedAt: T2 }] } as never,
      monate,
      'abgleichen-zuerst',
    );
    expect(row.hinweis).toBe('Auf dem Server geändert');
    await flushAll();

    const gesendet = mockEwtBulk.mock.calls[0][0] as { update: Ewt[] };
    expect(gesendet.update).toHaveLength(1);
    expect(gesendet.update[0]).toMatchObject({ _id: 'b', Schicht: 'N' });
    expect(row._state).toBe('unchanged');
    expect(row.hinweis).toBeNull();
    expect(row._updatedAt).toBe(T3);
  });

  it('"Lokale behalten" bei lokal geloeschter, serverseitig geaenderter Zeile: loescht sie auf dem Server', async () => {
    const table = tabelle([zeile('b', '2026-03-03')]);
    table.rows.setBaselines(new Map([['b', T1]]));
    const row = table.rows.array[0];
    row.deleteRow();

    applyConflictToTables(
      { EWT: [{ ...zeile('b', '2026-03-03', 'SP'), __updatedAt: T2 }] } as never,
      monate,
      'abgleichen-zuerst',
    );
    expect(row.hinweis).toBe('Auf dem Server geändert');
    await flushAll();

    expect((mockEwtBulk.mock.calls[0][0] as { delete: string[] }).delete).toEqual(['b']);
  });

  it('beschriftet nichts, wenn der Server denselben Stand wie der Basisstand hat', () => {
    const table = tabelle([zeile('b', '2026-03-03')]);
    table.rows.setBaselines(new Map([['b', T1]]));
    const row = table.rows.array[0];
    row.val({ ...row.cells, Schicht: 'N' });

    applyConflictToTables(
      { EWT: [{ ...zeile('b', '2026-03-03'), __updatedAt: T1 }] } as never,
      monate,
      'markieren-zuerst',
    );

    expect(row.hinweis).toBeNull();
  });

  it('nennt die serverseitig geaenderten Eintraege im Dialogtext', () => {
    const text = buildUnterschiedeMessage(
      new Map([
        [
          'Einsatzwechseltätigkeit',
          [{ beschreibung: 'EWT', monat: 3, lokal: 2, server: 2, nurLokal: 0, nurServer: 0, geaendert: 1 }],
        ],
      ]),
    );
    expect(text).toContain('<strong>1</strong> auf dem Server geändert');
  });
});
