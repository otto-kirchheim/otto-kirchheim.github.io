import { describe, expect, it } from 'bun:test';
import { tableReducer } from '@/shared/ui/custom-table/tableReducer';
import { getRowKey } from '@/shared/ui/custom-table/CustomTable';
import type { CustomTableTypes, RowRecord, TableReducerState } from '@/shared/ui/custom-table/customTableTypes';

interface TableRow extends CustomTableTypes {
  _id?: string;
  label: string;
  value?: number;
}

function emptyState(): TableReducerState<TableRow> {
  return { rows: [], columns: [], rowFilter: null, editingEnabled: null, sortingEnabled: null };
}

function findRow(state: TableReducerState<TableRow>, label: string): RowRecord<TableRow> | undefined {
  return state.rows.find(row => row.cells.label === label);
}

describe('tableReducer', () => {
  it('ADD legt eine neue Zeile mit eigener uid und _clientRequestId an', () => {
    const state = tableReducer(emptyState(), { type: 'ADD', value: { label: 'A' } });
    expect(state.rows).toHaveLength(1);
    expect(state.rows[0]._state).toBe('new');
    expect(state.rows[0].uid).toBeTruthy();
    expect(state.rows[0]._clientRequestId).toBeTruthy();
  });

  it('ADD mit explizitem state respektiert diesen', () => {
    const state = tableReducer(emptyState(), { type: 'ADD', value: { label: 'A' }, state: 'unchanged' });
    expect(state.rows[0]._state).toBe('unchanged');
    // 'unchanged' -> _originalCells gesetzt, kein _clientRequestId erzwungen.
    expect(state.rows[0]._originalCells).toEqual({ label: 'A' });
  });

  it('LOAD restauriert State aus Meta-Feldern (__localState/__errorMessage)', () => {
    const state = tableReducer(emptyState(), {
      type: 'LOAD',
      rows: [
        { label: 'unchanged-row', _id: 'a' },
        { label: 'new-row' },
        { label: 'modified-row', _id: 'b', __localState: 'modified' } as unknown as TableRow,
        { label: 'error-row', _id: 'c', __errorMessage: 'kaputt', __errorState: 'modified' } as unknown as TableRow,
      ],
    });

    expect(findRow(state, 'unchanged-row')?._state).toBe('unchanged');
    expect(findRow(state, 'new-row')?._state).toBe('new');
    expect(findRow(state, 'modified-row')?._state).toBe('modified');
    const errorRow = findRow(state, 'error-row');
    expect(errorRow?._state).toBe('error');
    expect(errorRow?._errorState).toBe('modified');
    expect(errorRow?._errorMessage).toBe('kaputt');
    // Meta-Felder duerfen nicht in den Zellen landen.
    expect(errorRow?.cells).not.toHaveProperty('__errorMessage');
  });

  it('LOAD mit add=true haengt an, statt zu ersetzen', () => {
    const first = tableReducer(emptyState(), { type: 'LOAD', rows: [{ label: 'A' }] });
    const second = tableReducer(first, { type: 'LOAD', rows: [{ label: 'B' }], add: true });
    expect(second.rows.map(r => r.cells.label)).toEqual(['A', 'B']);
  });

  it('UPDATE_CELLS setzt unchanged -> modified, laesst new unveraendert', () => {
    const withNew = tableReducer(emptyState(), { type: 'ADD', value: { label: 'A' } });
    const uidNew = withNew.rows[0].uid;
    const afterNewEdit = tableReducer(withNew, { type: 'UPDATE_CELLS', uid: uidNew, value: { label: 'A2' } });
    expect(afterNewEdit.rows[0]._state).toBe('new');
    expect(afterNewEdit.rows[0].cells.label).toBe('A2');

    const withUnchanged = tableReducer(emptyState(), {
      type: 'ADD',
      value: { label: 'B', _id: 'b' },
      state: 'unchanged',
    });
    const uidUnchanged = withUnchanged.rows[0].uid;
    const afterEdit = tableReducer(withUnchanged, {
      type: 'UPDATE_CELLS',
      uid: uidUnchanged,
      value: { label: 'B2', _id: 'b' },
    });
    expect(afterEdit.rows[0]._state).toBe('modified');
  });

  it('DELETE_ROW entfernt new-Zeilen direkt, soft-deleted alles andere', () => {
    const withNew = tableReducer(emptyState(), { type: 'ADD', value: { label: 'A' } });
    const afterDeleteNew = tableReducer(withNew, { type: 'DELETE_ROW', uid: withNew.rows[0].uid });
    expect(afterDeleteNew.rows).toHaveLength(0);

    const withExisting = tableReducer(emptyState(), {
      type: 'ADD',
      value: { label: 'B', _id: 'b' },
      state: 'unchanged',
    });
    const afterSoftDelete = tableReducer(withExisting, { type: 'DELETE_ROW', uid: withExisting.rows[0].uid });
    expect(afterSoftDelete.rows).toHaveLength(1);
    expect(afterSoftDelete.rows[0]._state).toBe('deleted');
    expect(afterSoftDelete.rows[0]._stateBeforeDelete).toBe('unchanged');
  });

  it('UNDO_DELETE stellt den vorherigen State wieder her', () => {
    const withExisting = tableReducer(emptyState(), {
      type: 'ADD',
      value: { label: 'B', _id: 'b' },
      state: 'unchanged',
    });
    const deleted = tableReducer(withExisting, { type: 'DELETE_ROW', uid: withExisting.rows[0].uid });
    const undone = tableReducer(deleted, { type: 'UNDO_DELETE', uid: deleted.rows[0].uid });
    expect(undone.rows[0]._state).toBe('unchanged');
    expect(undone.rows[0]._stateBeforeDelete).toBeUndefined();
  });

  it('DELETE_ALL entfernt new-Zeilen und markiert den Rest als deleted', () => {
    const loaded = tableReducer(emptyState(), {
      type: 'LOAD',
      rows: [{ label: 'existing', _id: 'a' }],
    });
    const withNew = tableReducer(loaded, { type: 'ADD', value: { label: 'brandnew' } });
    const afterDeleteAll = tableReducer(withNew, { type: 'DELETE_ALL' });
    expect(afterDeleteAll.rows).toHaveLength(1);
    expect(afterDeleteAll.rows[0].cells.label).toBe('existing');
    expect(afterDeleteAll.rows[0]._state).toBe('deleted');
  });

  it('COMMIT_AUTO_SAVE setzt new/modified auf unchanged, respektiert includedRowKeys (Commit-Race)', () => {
    const withNew = tableReducer(emptyState(), { type: 'ADD', value: { label: 'A' } });
    const includedRowKeys = new Set(withNew.rows.map(getRowKey));

    // Waehrend des "Requests" kommt eine zweite Zeile dazu -- nicht im Snapshot.
    const withSecondNew = tableReducer(withNew, { type: 'ADD', value: { label: 'B' } });

    const createdIds = new Map<string, string>([[getRowKey(withNew.rows[0]), 'server-id-1']]);
    const committed = tableReducer(withSecondNew, {
      type: 'COMMIT_AUTO_SAVE',
      createdIds,
      failedRowKeys: new Set(),
      includedRowKeys,
    });

    const [rowA, rowB] = committed.rows;
    expect(rowA._state).toBe('unchanged');
    expect(rowA._id).toBe('server-id-1');
    expect(rowA._clientRequestId).toBeUndefined();
    // Nicht im Snapshot enthaltene Zeile bleibt unangetastet.
    expect(rowB._state).toBe('new');
    expect(rowB._id).toBeUndefined();
  });

  it('COMMIT_AUTO_SAVE verwirft doppelte new-Zeile, wenn Backend beiden dieselbe _id zuordnet', () => {
    const withFirstNew = tableReducer(emptyState(), { type: 'ADD', value: { label: 'A' } });
    const withBothNew = tableReducer(withFirstNew, { type: 'ADD', value: { label: 'A' } });
    const includedRowKeys = new Set(withBothNew.rows.map(getRowKey));

    // Inhaltsgleiche Zeilen (z. B. versehentlich doppelt angelegt): Backend dedupliziert
    // (`findExactDuplicate`) und liefert fuer beide dieselbe `_id`.
    const createdIds = new Map<string, string>(withBothNew.rows.map(row => [getRowKey(row), 'server-id-1']));
    const committed = tableReducer(withBothNew, {
      type: 'COMMIT_AUTO_SAVE',
      createdIds,
      failedRowKeys: new Set(),
      includedRowKeys,
    });

    expect(committed.rows).toHaveLength(1);
    expect(committed.rows[0]._state).toBe('unchanged');
    expect(committed.rows[0]._id).toBe('server-id-1');
  });

  it('COMMIT_CHANGES entfernt erfolgreich geloeschte Zeilen aus dem Snapshot, laesst neue Loeschungen unangetastet', () => {
    const loaded = tableReducer(emptyState(), {
      type: 'LOAD',
      rows: [
        { label: 'a', _id: 'a' },
        { label: 'b', _id: 'b' },
      ],
    });
    const deletedA = tableReducer(loaded, { type: 'DELETE_ROW', uid: findRow(loaded, 'a')!.uid });
    const includedRowKeys = new Set([getRowKey(findRow(deletedA, 'a')!)]);

    // Waehrend des Requests wird auch b geloescht -- nicht im Snapshot.
    const deletedBoth = tableReducer(deletedA, { type: 'DELETE_ROW', uid: findRow(deletedA, 'b')!.uid });

    const committed = tableReducer(deletedBoth, {
      type: 'COMMIT_CHANGES',
      createdIds: new Map(),
      failedRowKeys: new Set(),
      includedRowKeys,
    });

    expect(committed.rows).toHaveLength(1);
    expect(committed.rows[0].cells.label).toBe('b');
    expect(committed.rows[0]._state).toBe('deleted');
  });

  it('SYNC_CELLS_SILENTLY aktualisiert Zellen ohne den State zu aendern', () => {
    const loaded = tableReducer(emptyState(), { type: 'LOAD', rows: [{ label: 'a', _id: 'a', value: 1 }] });
    const synced = tableReducer(loaded, {
      type: 'SYNC_CELLS_SILENTLY',
      transform: row => (row._id === 'a' ? { ...row.cells, value: 99 } : null),
    });
    expect(synced.rows[0].cells.value).toBe(99);
    expect(synced.rows[0]._state).toBe('unchanged');
    expect(synced.rows[0]._originalCells?.value).toBe(99);
  });

  it('PATCH_CELLS_AS_MODIFIED markiert eine unchanged-Zeile als modified', () => {
    const loaded = tableReducer(emptyState(), { type: 'LOAD', rows: [{ label: 'a', _id: 'a', value: 1 }] });
    const patched = tableReducer(loaded, {
      type: 'PATCH_CELLS_AS_MODIFIED',
      transform: row => (row._id === 'a' ? { ...row.cells, value: 42 } : null),
    });
    expect(patched.rows[0].cells.value).toBe(42);
    expect(patched.rows[0]._state).toBe('modified');
  });

  it('MARK_DIRTY_BY_MATCH markiert passende Zeilen als modified/new, ueberspringt deleted', () => {
    const loaded = tableReducer(emptyState(), {
      type: 'LOAD',
      rows: [
        { label: 'match', _id: 'a' },
        { label: 'no-match', _id: 'b' },
      ],
    });
    const deleted = tableReducer(loaded, { type: 'DELETE_ROW', uid: findRow(loaded, 'match')!.uid });
    const marked = tableReducer(deleted, { type: 'MARK_DIRTY_BY_MATCH', matcher: () => true });
    // 'match' ist bereits deleted -> bleibt deleted (uebersprungen).
    expect(findRow(marked, 'match')?._state).toBe('deleted');
    expect(findRow(marked, 'no-match')?._state).toBe('modified');
  });

  it('RECONCILE_DELETED legt lokale Zeilen ohne Server-Gegenstueck neu an (new, ohne _id) und haengt Server-Extras als deleted an', () => {
    const loaded = tableReducer(emptyState(), {
      type: 'LOAD',
      rows: [
        { label: 'both', _id: 'both' },
        { label: 'local-only', _id: 'local-only' },
      ],
    });
    const reconciled = tableReducer(loaded, {
      type: 'RECONCILE_DELETED',
      serverRows: [
        { label: 'both', _id: 'both' },
        { label: 'server-only', _id: 'server-only' },
      ],
      matcher: () => true,
    });

    expect(findRow(reconciled, 'both')?._state).toBe('unchanged');
    // Server kennt die Zeile nicht mehr: ein Delete wuerde mit "nicht gefunden" scheitern und die Eingabe
    // nie uebernommen. Die Zeile wird deshalb neu angelegt -- ohne alte `_id`, mit eigener `clientRequestId`.
    const localOnly = findRow(reconciled, 'local-only');
    expect(localOnly?._state).toBe('new');
    expect(localOnly?._id).toBeUndefined();
    expect((localOnly?.cells as Record<string, unknown>)._id).toBeUndefined();
    expect(localOnly?._clientRequestId).toBeTruthy();
    const serverOnly = findRow(reconciled, 'server-only');
    expect(serverOnly?._state).toBe('deleted');
    expect(serverOnly?.uid).toBeTruthy();
    // Beschriftung fuer den Vergleichen-Modus: sonst sehen lokale und Server-Zeile identisch aus.
    expect(localOnly?._hinweis).toBe('Lokal – bleibt');
    expect(serverOnly?._hinweis).toBe('Server – wird gelöscht');
    expect(findRow(reconciled, 'both')?._hinweis).toBeUndefined();
  });

  it('LOAD uebernimmt __updatedAt als Basisstand der Zeile und nicht als Zelle', () => {
    const loaded = tableReducer(emptyState(), {
      type: 'LOAD',
      rows: [{ label: 'A', _id: 'a', __updatedAt: '2026-12-01T10:00:00.000Z' } as TableRow],
    });
    expect(loaded.rows[0]._updatedAt).toBe('2026-12-01T10:00:00.000Z');
    expect((loaded.rows[0].cells as Record<string, unknown>).__updatedAt).toBeUndefined();
  });

  it('SET_BASELINES setzt den Basisstand per _id und laesst Zustand und Zellen unveraendert', () => {
    const loaded = tableReducer(emptyState(), { type: 'LOAD', rows: [{ label: 'A', _id: 'a' }, { label: 'B' }] });
    const next = tableReducer(loaded, {
      type: 'SET_BASELINES',
      updatedAtById: new Map([['a', '2026-12-02T10:00:00.000Z']]),
    });
    expect(findRow(next, 'A')?._updatedAt).toBe('2026-12-02T10:00:00.000Z');
    expect(findRow(next, 'A')?._state).toBe('unchanged');
    expect(findRow(next, 'B')?._updatedAt).toBeUndefined();
  });

  it('RECONCILE_DELETED: neu angelegte Zeile verliert den Basisstand, angehaengte Serverzeile uebernimmt ihren', () => {
    const loaded = tableReducer(emptyState(), {
      type: 'LOAD',
      rows: [{ label: 'lokal', _id: 'l', __updatedAt: '2026-12-01T10:00:00.000Z' } as TableRow],
    });
    const reconciled = tableReducer(loaded, {
      type: 'RECONCILE_DELETED',
      serverRows: [{ label: 'server', _id: 's', __updatedAt: '2026-12-02T10:00:00.000Z' } as TableRow],
      matcher: () => true,
    });
    expect(findRow(reconciled, 'lokal')?._updatedAt).toBeUndefined();
    expect(findRow(reconciled, 'server')?._updatedAt).toBe('2026-12-02T10:00:00.000Z');
    expect((findRow(reconciled, 'server')?.cells as Record<string, unknown>).__updatedAt).toBeUndefined();
  });

  it('UNDO_DELETE entfernt die Beschriftung "Server – wird gelöscht", die Zeile bleibt ja bestehen', () => {
    const loaded = tableReducer(emptyState(), { type: 'LOAD', rows: [] });
    const reconciled = tableReducer(loaded, {
      type: 'RECONCILE_DELETED',
      serverRows: [{ label: 'server', _id: 's' }],
      matcher: () => true,
    });
    const row = findRow(reconciled, 'server')!;
    expect(row._hinweis).toBe('Server – wird gelöscht');

    const undone = tableReducer(reconciled, { type: 'UNDO_DELETE', uid: row.uid });
    expect(findRow(undone, 'server')?._state).toBe('unchanged');
    expect(findRow(undone, 'server')?._hinweis).toBeUndefined();
  });

  it('COMMIT_CHANGES entfernt die Beschriftung der gespeicherten Zeile', () => {
    const loaded = tableReducer(emptyState(), { type: 'LOAD', rows: [{ label: 'local-only', _id: 'local-only' }] });
    const reconciled = tableReducer(loaded, { type: 'RECONCILE_DELETED', serverRows: [], matcher: () => true });
    const row = findRow(reconciled, 'local-only')!;
    const committed = tableReducer(reconciled, {
      type: 'COMMIT_CHANGES',
      createdIds: new Map([[getRowKey(row), 'neu-1']]),
      failedRowKeys: new Set(),
    });
    expect(findRow(committed, 'local-only')?._state).toBe('unchanged');
    expect(findRow(committed, 'local-only')?._hinweis).toBeUndefined();
  });

  it('TOGGLE_COLUMN_SORT setzt genau eine Spalte auf sortiert, alle anderen zurueck', () => {
    const state: TableReducerState<TableRow> = {
      ...emptyState(),
      columns: [
        {
          name: 'a',
          title: 'A',
          longTitle: 'A',
          breakpoints: null,
          sortable: true,
          sorted: true,
          direction: 'ASC',
          type: 'text',
          parser: v => String(v),
          classes: [],
          visible: true,
          html: false,
        },
        {
          name: 'b',
          title: 'B',
          longTitle: 'B',
          breakpoints: null,
          sortable: true,
          sorted: false,
          direction: null,
          type: 'text',
          parser: v => String(v),
          classes: [],
          visible: true,
          html: false,
        },
      ],
    };
    const toggled = tableReducer(state, { type: 'TOGGLE_COLUMN_SORT', columnName: 'b' });
    expect(toggled.columns.find(c => c.name === 'a')).toMatchObject({ sorted: false, direction: null });
    expect(toggled.columns.find(c => c.name === 'b')).toMatchObject({ sorted: true, direction: 'ASC' });
  });

  it('Zustandsobjekte werden nicht mutiert (Immutabilitaet)', () => {
    const before = tableReducer(emptyState(), { type: 'ADD', value: { label: 'A' } });
    const beforeSnapshot = JSON.parse(JSON.stringify(before));
    tableReducer(before, { type: 'UPDATE_CELLS', uid: before.rows[0].uid, value: { label: 'A2' } });
    expect(before).toEqual(beforeSnapshot);
  });
});
