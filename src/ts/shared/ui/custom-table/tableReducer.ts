/**
 * Reiner Reducer-Kern für `CustomTable`. Jede Aktion entspricht einer `Row`/`Rows`-Methode
 * (Zuordnung an den Varianten von `TableAction` in `customTableTypes.ts`) und ist eine reine
 * `(state, action) => state`-Funktion, die immer ein NEUES State-Objekt zurückgibt.
 *
 * Bewusste Abweichung von strikter Reducer-Reinheit: `createRowRecord()` vergibt per `uuidv4()`
 * ein `uid` für neu erzeugte Zeilen. Das ist dieselbe pragmatische Praxis wie in Redux Toolkit
 * (`nanoid()` in Reducern) -- ein `uid` ist reiner interner Cache-Schlüssel, den nichts jemals
 * über zwei Aufrufe hinweg vergleicht; ein verworfener Wert aus Reacts StrictMode-Doppelaufruf
 * hat keine beobachtbare Auswirkung.
 *
 * `drawRows()`/`_notifyChange()`-Seiteneffekte gehören bewusst NICHT hierher, sondern in die
 * Shim-Schicht (`Row.ts`/`Rows.ts`).
 */
import { v4 as uuidv4 } from 'uuid';
import { stripMetaFields } from '../../lib/ressource/metaFields';
import { getEffectiveRowState, getRowKey } from './customTableTypes';
import type {
  CustomTableTypes,
  DirtyRowState,
  RowRecord,
  RowState,
  TableAction,
  TableReducerState,
} from './customTableTypes';

const NON_ERROR_ROW_STATES: readonly RowState[] = ['unchanged', 'new', 'modified', 'deleted'];
const DIRTY_ROW_STATES: readonly DirtyRowState[] = ['new', 'modified', 'deleted'];

/** Beschriftung einer lokal neu angelegten Zeile, deren Server-Id unbekannt war. */
export const HINWEIS_LOKAL_BLEIBT = 'Lokal – bleibt';
/** Beschriftung einer Serverzeile ohne lokales Gegenstück (wird beim Speichern gelöscht). */
export const HINWEIS_SERVER_LOESCHEN = 'Server – wird gelöscht';
/** Beschriftung einer lokal geänderten/gelöschten Zeile, die der Server inzwischen anders hat. */
export const HINWEIS_SERVER_GEAENDERT = 'Auf dem Server geändert';

/**
 * Baut den `RowRecord` einer Zeile: vergibt `uid`, übernimmt `_id` bzw. `clientRequestId` aus den
 * Zellen, erzeugt für `new` bei Bedarf eine `_clientRequestId` und sichert für `unchanged` die
 * `_originalCells`. Gespeicherte Zeilen mit Meta-Feldern laufen über `restoreRowRecord()`.
 *
 * @typeParam T - Zeilentyp der Tabelle.
 * @param cells - Zellenwerte der Zeile.
 * @param state - Anfangszustand; Standard `'unchanged'`.
 * @returns Neuer `RowRecord` mit frischer `uid`.
 */
export function createRowRecord<T extends CustomTableTypes>(cells: T, state: RowState = 'unchanged'): RowRecord<T> {
  // `__updatedAt` (Basisstand vom Server) ist Meta-Information der Zeile, keine Zelle.
  const { __updatedAt: updatedAt, ...ohneMeta } = cells as Record<string, unknown>;
  if (typeof updatedAt === 'string') cells = ohneMeta as T;
  const record: RowRecord<T> = {
    uid: uuidv4(),
    cells,
    _state: state,
    _errorMessage: null,
  };
  if (typeof updatedAt === 'string') record._updatedAt = updatedAt;
  const raw = cells as Record<string, unknown>;
  if (typeof raw._id === 'string') record._id = raw._id;
  if (typeof raw.clientRequestId === 'string') record._clientRequestId = raw.clientRequestId;
  if (state === 'new' && !record._clientRequestId) record._clientRequestId = uuidv4();
  if (state === 'unchanged') record._originalCells = { ...cells };
  return record;
}

/**
 * Baut den `RowRecord` einer gespeicherten Zeile und stellt den lokalen Zustand aus den
 * Meta-Feldern wieder her (`__localState`, bei Fehlern `__errorMessage`/`__errorState`). Die
 * Meta-Felder werden aus den Zellen entfernt.
 *
 * @typeParam T - Zeilentyp der Tabelle.
 * @param row - Zeile, ggf. mit Meta-Feldern aus dem Storage.
 * @param fallbackState - Zustand, wenn `__localState` fehlt oder ungültig ist (erhält, ob die Zeile eine `_id` hat).
 * @returns Neuer `RowRecord`.
 */
export function restoreRowRecord<T extends CustomTableTypes>(
  row: T,
  fallbackState: (hasId: boolean) => RowState,
): RowRecord<T> {
  const r = row as Record<string, unknown>;
  const storedLocalState = r.__localState as string | undefined;
  const storedErrorMsg = r.__errorMessage as string | undefined;
  const storedErrorState = r.__errorState as string | undefined;
  const cells = stripMetaFields({ ...row }) as T;
  const hasId = typeof (cells as Record<string, unknown>)._id === 'string';

  const baseState: RowState = NON_ERROR_ROW_STATES.includes(storedLocalState as RowState)
    ? (storedLocalState as RowState)
    : fallbackState(hasId);
  const record = createRowRecord(cells, baseState);
  if (typeof r.__updatedAt === 'string') record._updatedAt = r.__updatedAt;

  if (storedErrorMsg) {
    record._state = 'error';
    record._errorState = DIRTY_ROW_STATES.includes(storedErrorState as DirtyRowState)
      ? (storedErrorState as DirtyRowState)
      : hasId
        ? 'modified'
        : 'new';
    record._errorMessage = storedErrorMsg;
  }
  return record;
}

/**
 * Gemeinsamer Commit-Schritt für `COMMIT_CHANGES`/`COMMIT_AUTO_SAVE`: setzt `new`/`modified`
 * (und bei `deleted` nur die Fehlermarker) zurück, außer für fehlgeschlagene Zeilen und
 * Zeilen außerhalb des Snapshots. Neue Zeilen bekommen ihre `_id` über ihren eigenen
 * `getRowKey()` -- nicht über die Position: `CustomTableView` sortiert `rows.array` in place, die
 * Reihenfolge im State weicht dann von der des gesendeten Snapshots ab.
 *
 * @typeParam T - Zeilentyp der Tabelle.
 * @param rows - Aktuelle Zeilen.
 * @param createdIds - `getRowKey()` der neuen Zeile -> vom Backend vergebene `_id`.
 * @param failedRowKeys - `getRowKey()`-Schlüssel fehlgeschlagener Zeilen.
 * @param includedRowKeys - Snapshot der zu committenden Zeilen; `undefined` = alle.
 * @param editedRowKeys - Zeilen, die sich seit dem Senden geändert haben. Der Server kennt nur den gesendeten
 *   Stand: sie übernehmen die `_id`, bleiben aber `modified`, sonst ginge die neuere Eingabe verloren.
 * @returns Neues Zeilen-Array.
 */
function commitCreateAndUpdate<T extends CustomTableTypes>(
  rows: RowRecord<T>[],
  createdIds: ReadonlyMap<string, string> | undefined,
  failedRowKeys: ReadonlySet<string>,
  includedRowKeys: ReadonlySet<string> | undefined,
  editedRowKeys: ReadonlySet<string> | undefined,
): RowRecord<T>[] {
  // Inhaltsgleiche `new`-Zeilen (z. B. versehentlich doppelt angelegt) kann das Backend auf
  // dasselbe Dokument deduplizieren (`findExactDuplicate`) und beiden dieselbe `_id` zurückgeben.
  // Ohne diese Prüfung blieben dann zwei lokale Zeilen mit identischer `_id` stehen (Duplikat-
  // Anzeige, obwohl der Server nur ein Dokument hat); die zweite wird hier verworfen.
  const usedIds = new Set(
    rows
      .filter(row => getEffectiveRowState(row) !== 'new')
      .map(row => row._id)
      .filter((id): id is string => Boolean(id)),
  );

  return rows
    .map(row => {
      const effectiveState = getEffectiveRowState(row);
      const inBatch = includedRowKeys === undefined || includedRowKeys.has(getRowKey(row));

      switch (effectiveState) {
        case 'new': {
          if (!inBatch) return row;
          const rowKey = getRowKey(row);
          if (failedRowKeys.has(rowKey)) return row;
          const newId = createdIds?.get(rowKey) ?? row._id;
          // Ohne Server-`_id` gilt die Zeile nicht als gespeichert: bleibt `new` und geht beim
          // nächsten Save erneut raus (Idempotenz über `clientRequestId` verhindert Duplikate).
          if (!newId) return row;
          if (usedIds.has(newId)) return null;
          usedIds.add(newId);
          const cells = { ...row.cells, _id: newId } as T;
          if (editedRowKeys?.has(rowKey)) {
            return {
              ...row,
              _id: newId,
              cells,
              _state: 'modified' as RowState,
              _errorState: undefined,
              _errorMessage: null,
              _clientRequestId: undefined,
              _originalCells: undefined,
              _hinweis: undefined,
            };
          }
          return {
            ...row,
            _id: newId,
            cells,
            _state: 'unchanged' as RowState,
            _errorState: undefined,
            _errorMessage: null,
            _clientRequestId: undefined,
            _originalCells: { ...cells },
            _hinweis: undefined,
          };
        }
        case 'modified':
          if (!inBatch || failedRowKeys.has(getRowKey(row)) || editedRowKeys?.has(getRowKey(row))) return row;
          return {
            ...row,
            _state: 'unchanged' as RowState,
            _errorState: undefined,
            _errorMessage: null,
            _originalCells: { ...row.cells },
            _hinweis: undefined,
          };
        case 'deleted':
          if (!inBatch || failedRowKeys.has(getRowKey(row))) return row;
          return { ...row, _errorState: undefined, _errorMessage: null, _hinweis: undefined };
        default:
          return row;
      }
    })
    .filter((row): row is RowRecord<T> => row !== null);
}

/**
 * Reducer für den Zeilen-/Spaltenzustand einer `CustomTable`.
 *
 * @typeParam T - Zeilentyp der Tabelle.
 * @param state - Bisheriger State.
 * @param action - Auszuführende Aktion.
 * @returns Neuer State; bei unbekannter Aktion oder nicht gefundener Zeile der unveränderte State.
 */
export function tableReducer<T extends CustomTableTypes>(
  state: TableReducerState<T>,
  action: TableAction<T>,
): TableReducerState<T> {
  switch (action.type) {
    case 'ADD': {
      const newRow = createRowRecord(action.value, action.state ?? 'new');
      return { ...state, rows: [...state.rows, newRow] };
    }

    case 'LOAD': {
      const loadedRows = action.rows.map(row => restoreRowRecord(row, hasId => (hasId ? 'unchanged' : 'new')));
      return { ...state, rows: action.add ? [...state.rows, ...loadedRows] : loadedRows };
    }

    case 'SET_FILTER':
      return { ...state, rowFilter: action.filter };

    case 'UPDATE_CELLS':
      return {
        ...state,
        rows: state.rows.map(row => {
          if (row.uid !== action.uid) return row;
          const raw = action.value as Record<string, unknown>;
          const nextId = typeof raw._id === 'string' ? raw._id : row._id;

          if (row._state === 'error') {
            return {
              ...row,
              cells: action.value,
              _id: nextId,
              _state: row._errorState === 'new' ? ('new' as RowState) : ('modified' as RowState),
              _errorState: undefined,
              _errorMessage: null,
            };
          }
          if (row._state === 'unchanged') {
            return { ...row, cells: action.value, _id: nextId, _state: 'modified' as RowState };
          }
          // 'new' bleibt 'new', 'deleted'/'modified' behalten ihren State.
          return { ...row, cells: action.value, _id: nextId };
        }),
      };

    case 'DELETE_ROW': {
      const target = state.rows.find(row => row.uid === action.uid);
      if (!target) return state;
      const effectiveState = getEffectiveRowState(target);
      if (effectiveState === 'new') {
        return { ...state, rows: state.rows.filter(row => row.uid !== action.uid) };
      }
      return {
        ...state,
        rows: state.rows.map(row =>
          row.uid === action.uid
            ? {
                ...row,
                _stateBeforeDelete: effectiveState,
                _state: 'deleted' as RowState,
                _errorState: undefined,
                _errorMessage: null,
              }
            : row,
        ),
      };
    }

    case 'UNDO_DELETE':
      return {
        ...state,
        rows: state.rows.map(row => {
          if (row.uid !== action.uid || getEffectiveRowState(row) !== 'deleted') return row;
          return {
            ...row,
            _state: row._stateBeforeDelete ?? ('unchanged' as RowState),
            _stateBeforeDelete: undefined,
            _errorState: undefined,
            _errorMessage: null,
            // "Server – wird gelöscht" stimmt nach dem Zurückholen nicht mehr (die Zeile bleibt).
            _hinweis: row._hinweis === HINWEIS_SERVER_LOESCHEN ? undefined : row._hinweis,
          };
        }),
      };

    case 'SET_ROW_FIELD':
      return {
        ...state,
        rows: state.rows.map(row => (row.uid === action.uid ? { ...row, [action.field]: action.value } : row)),
      };

    case 'DELETE_ALL':
      return {
        ...state,
        rows: state.rows
          .filter(row => getEffectiveRowState(row) !== 'new')
          .map(row =>
            getEffectiveRowState(row) === 'deleted'
              ? row
              : { ...row, _state: 'deleted' as RowState, _errorState: undefined, _errorMessage: null },
          ),
      };

    case 'COMMIT_CHANGES': {
      const rows = commitCreateAndUpdate(
        state.rows,
        action.createdIds,
        action.failedRowKeys,
        action.includedRowKeys,
        action.editedRowKeys,
      );
      const filtered = rows.filter(row => {
        if (getEffectiveRowState(row) !== 'deleted') return true;
        if (action.failedRowKeys.has(getRowKey(row))) return true;
        return action.includedRowKeys !== undefined && !action.includedRowKeys.has(getRowKey(row));
      });
      return { ...state, rows: filtered };
    }

    case 'COMMIT_AUTO_SAVE':
      return {
        ...state,
        rows: commitCreateAndUpdate(
          state.rows,
          action.createdIds,
          action.failedRowKeys,
          action.includedRowKeys,
          action.editedRowKeys,
        ),
      };

    case 'SET_HINWEISE':
      return {
        ...state,
        rows: state.rows.map(row => {
          const hinweis = action.transform(row);
          return hinweis === null ? row : { ...row, _hinweis: hinweis };
        }),
      };

    case 'SET_BASELINES':
      return {
        ...state,
        rows: state.rows.map(row => {
          const updatedAt = row._id ? action.updatedAtById.get(row._id) : undefined;
          return updatedAt && updatedAt !== row._updatedAt ? { ...row, _updatedAt: updatedAt } : row;
        }),
      };

    case 'SYNC_CELLS_SILENTLY':
      return {
        ...state,
        rows: state.rows.map(row => {
          if (row._state === 'deleted') return row;
          const next = action.transform(row);
          if (next === null) return row;
          return row._state === 'unchanged'
            ? { ...row, cells: next, _originalCells: { ...next } }
            : { ...row, cells: next };
        }),
      };

    case 'PATCH_CELLS_AS_MODIFIED':
      return {
        ...state,
        rows: state.rows.map(row => {
          if (row._state === 'deleted') return row;
          const next = action.transform(row);
          if (next === null) return row;
          return row._state === 'unchanged'
            ? { ...row, cells: next, _state: 'modified' as RowState }
            : { ...row, cells: next };
        }),
      };

    case 'MARK_DIRTY_BY_MATCH':
      return {
        ...state,
        rows: state.rows.map(row => {
          if (row._state === 'deleted') return row;
          if (!action.matcher(row.cells)) return row;
          return {
            ...row,
            _state: (typeof row._id === 'string' && row._id.length > 0 ? 'modified' : 'new') as RowState,
          };
        }),
      };

    case 'RECONCILE_DELETED': {
      const serverIds = new Set(
        action.serverRows
          .filter(row => typeof (row as Record<string, unknown>)._id === 'string')
          .map(row => (row as Record<string, unknown>)._id as string),
      );

      const markedDeleted = state.rows.map(row => {
        if (row._state === 'deleted') return row;
        if (typeof row._id !== 'string') return row;
        if (!action.matcher(row.cells)) return row;
        if (serverIds.has(row._id)) return row;
        // Der Server kennt die Zeile nicht (mehr). Ein Delete scheitert dort mit "nicht gefunden", ein Update
        // ebenso -- die lokale Eingabe ginge nie ueber. Deshalb als neue Zeile anlegen: ohne alte `_id`,
        // mit eigener `clientRequestId` (Idempotenz bei Retry).
        const { _id: _verworfen, ...cellsOhneId } = row.cells as Record<string, unknown>;
        return {
          ...row,
          _id: undefined,
          cells: cellsOhneId as T,
          _state: 'new' as RowState,
          _errorState: undefined,
          _errorMessage: null,
          _originalCells: undefined,
          _stateBeforeDelete: undefined,
          _clientRequestId: uuidv4(),
          _hinweis: HINWEIS_LOKAL_BLEIBT,
          // Die Zeile wird neu angelegt: kein Serverdokument mehr, auf dem sie aufbaut.
          _updatedAt: undefined,
        };
      });

      const existingIds = new Set(
        markedDeleted.filter(row => typeof row._id === 'string').map(row => row._id as string),
      );
      const appended: RowRecord<T>[] = [];
      for (const serverRow of action.serverRows) {
        const id = (serverRow as Record<string, unknown>)._id;
        if (typeof id !== 'string' || existingIds.has(id) || !action.matcher(serverRow)) continue;
        appended.push({ ...createRowRecord(serverRow, 'deleted'), _hinweis: HINWEIS_SERVER_LOESCHEN });
      }
      return { ...state, rows: [...markedDeleted, ...appended] };
    }

    case 'TOGGLE_COLUMN_SORT':
      return {
        ...state,
        columns: state.columns.map(column => {
          if (column.name !== action.columnName) return { ...column, sorted: false, direction: null };
          const direction = column.direction === 'ASC' ? 'DESC' : 'ASC';
          return { ...column, sorted: true, direction };
        }),
      };

    default:
      return state;
  }
}
