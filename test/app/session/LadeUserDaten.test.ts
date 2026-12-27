import { beforeEach, describe, expect, it, vi } from 'bun:test';

const {
  overwriteUserDatenMock,
  aktualisiereBerechnungMock,
  generateTableBerechnungMock,
  generateEingabeMaskeEinstellungenMock,
  createSnackBarMock,
  storageCheckMock,
  storageGetMock,
  storageSetMock,
  storageRemoveMock,
  storageGetTimestampMock,
  storageSetWithTimestampMock,
  buttonDisableMock,
  clearLoadingMock,
  updateTabVisibilityMock,
  loadAllYearDataMock,
  publishEventMock,
  flushAllMock,
  flushResourceMock,
  isAutoSaveEnabledMock,
  setAutoSaveEnabledMock,
  cancelAllPendingMock,
  scheduleAutoSaveMock,
} = vi.hoisted(() => ({
  overwriteUserDatenMock: vi.fn(),
  aktualisiereBerechnungMock: vi.fn(),
  generateTableBerechnungMock: vi.fn(),
  generateEingabeMaskeEinstellungenMock: vi.fn(),
  createSnackBarMock: vi.fn(),
  storageCheckMock: vi.fn(),
  storageGetMock: vi.fn(),
  storageSetMock: vi.fn(),
  storageRemoveMock: vi.fn(),
  storageGetTimestampMock: vi.fn(),
  storageSetWithTimestampMock: vi.fn(),
  buttonDisableMock: vi.fn(),
  clearLoadingMock: vi.fn(),
  updateTabVisibilityMock: vi.fn(),
  loadAllYearDataMock: vi.fn(),
  publishEventMock: vi.fn(),
  flushAllMock: vi.fn().mockResolvedValue(undefined),
  flushResourceMock: vi.fn().mockResolvedValue(undefined),
  isAutoSaveEnabledMock: vi.fn().mockReturnValue(true),
  setAutoSaveEnabledMock: vi.fn(),
  cancelAllPendingMock: vi.fn(),
  scheduleAutoSaveMock: vi.fn(),
}));

vi.mock('@/app/session/overwriteUserDaten', () => ({
  default: overwriteUserDatenMock,
}));

vi.mock('@/pages/berechnung', () => ({
  aktualisiereBerechnung: aktualisiereBerechnungMock,
}));

vi.mock('@/pages/berechnung/generateTableBerechnung', () => ({
  default: generateTableBerechnungMock,
}));

vi.mock('@/pages/einstellungen/model', () => ({
  generateEingabeMaskeEinstellungen: generateEingabeMaskeEinstellungenMock,
}));

vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({
  createSnackBar: createSnackBarMock,
}));

vi.mock('@/shared/lib/storage/Storage', () => ({
  default: {
    check: storageCheckMock,
    get: storageGetMock,
    set: storageSetMock,
    remove: storageRemoveMock,
    getTimestamp: storageGetTimestampMock,
    setWithTimestamp: storageSetWithTimestampMock,
  },
}));

vi.mock('@/shared/ui/button-loading/buttonDisable', () => ({
  default: buttonDisableMock,
}));

vi.mock('@/shared/ui/button-loading/clearLoading', () => ({
  default: clearLoadingMock,
}));

vi.mock('@/shared/model/navigation/updateTabVisibility', () => ({
  default: updateTabVisibilityMock,
}));

vi.mock('@/shared/api/apiService', () => ({
  loadAllYearData: loadAllYearDataMock,
}));

vi.mock('@/shared/lib/events/appEvents', () => ({ onEvent: vi.fn(), publishEvent: publishEventMock }));
vi.mock('@/shared/types/api', () => ({ unwrapEnvelope: vi.fn() }));

vi.mock('@/shared/lib/autosave/autoSave', () => ({
  flushAll: flushAllMock,
  flushResource: flushResourceMock,
  isAutoSaveEnabled: isAutoSaveEnabledMock,
  setAutoSaveEnabled: setAutoSaveEnabledMock,
  cancelAllPending: cancelAllPendingMock,
  scheduleAutoSave: scheduleAutoSaveMock,
  markResourcesIdle: vi.fn(),
  hasPendingTableChanges: vi.fn().mockReturnValue(false),
  getResourceStatus: vi.fn().mockReturnValue({ status: 'idle' }),
}));

import '@/app/features';
import { istKonfliktOffen } from '@/shared/lib/autosave/konfliktStatus';
import loadUserDaten, { verwerfeKonflikt } from '@/app/session/loadUserDaten';
import { hideConflictReviewBanner, showConflictReviewBanner } from '@/features/auth/ui';
import { isNavigationSichtbar, setNavigationSichtbar } from '@/shared/model/navigation/navigationVisibleStore';

type MockRow = { _id?: string; _state: string; cells: Record<string, unknown>; CustomTable: unknown; columns: unknown };

type MockTableInstance = {
  rows: {
    load: ReturnType<typeof vi.fn>;
    setFilter: ReturnType<typeof vi.fn>;
    array: MockRow[];
    getChanges: ReturnType<typeof vi.fn>;
    markRowsDirtyByMatch: (matcher: (cells: Record<string, unknown>) => boolean) => number;
    reconcileDeletedRows: (
      serverRows: Record<string, unknown>[],
      matcher: (cells: Record<string, unknown>) => boolean,
    ) => number;
    setHinweise: ReturnType<typeof vi.fn>;
  };
  drawRows: ReturnType<typeof vi.fn>;
  columns: { array: [] };
};

/**
 * Spiegelt `Rows.ts`s `markRowsDirtyByMatch()`/`reconcileDeletedRows()` auf diesem
 * Test-Fake (`rows.array` sind hier plain Objects, keine echten `Row`-Instanzen) --
 * gleiche Semantik wie die echte Klasse, siehe `tasks/todo.md`/Plan-Dokument.
 */
function createTable(id: string, loadSpy: ReturnType<typeof vi.fn>): MockTableInstance {
  const instance: MockTableInstance = {
    rows: {
      load: loadSpy,
      setFilter: vi.fn(),
      array: [],
      getChanges: vi.fn().mockReturnValue({ create: [], update: [], delete: [] }),
      setHinweise: vi.fn(),
      markRowsDirtyByMatch: matcher => {
        let count = 0;
        for (const row of instance.rows.array) {
          if (row._state === 'deleted') continue;
          if (!matcher(row.cells)) continue;
          row._state = typeof row._id === 'string' && row._id.length > 0 ? 'modified' : 'new';
          count += 1;
        }
        return count;
      },
      reconcileDeletedRows: (serverRows, matcher) => {
        const serverIds = new Set(serverRows.filter(row => typeof row._id === 'string').map(row => row._id as string));
        let count = 0;
        for (const row of instance.rows.array) {
          if (row._state === 'deleted') continue;
          if (typeof row._id !== 'string') continue;
          if (!matcher(row.cells)) continue;
          if (serverIds.has(row._id)) continue;
          // Server kennt die Zeile nicht: neu anlegen statt loeschen (wie `tableReducer.ts`).
          row._state = 'new';
          delete row._id;
          delete row.cells._id;
          count += 1;
        }
        const existingIds = new Set(
          instance.rows.array.filter(row => typeof row._id === 'string').map(row => row._id as string),
        );
        for (const serverRow of serverRows) {
          const id = serverRow._id;
          if (typeof id !== 'string' || existingIds.has(id) || !matcher(serverRow)) continue;
          instance.rows.array.push({
            _id: id,
            _state: 'deleted',
            cells: serverRow,
            CustomTable: instance,
            columns: instance.columns,
          });
          count += 1;
        }
        return count;
      },
    },
    drawRows: vi.fn(),
    columns: { array: [] },
  };
  const table = document.createElement('table') as HTMLTableElement & { instance: MockTableInstance };
  table.id = id;
  table.instance = instance;
  document.body.appendChild(table);
  return instance;
}

describe('loadUserDaten', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <h1 id="Willkommen"></h1>
      <div id="conflictReviewBannerMount"></div>
    `;
    setNavigationSichtbar(false);
    vi.clearAllMocks();
  });

  it('verwirft die Antwort, wenn waehrend des Ladens der Benutzer gewechselt wurde', async () => {
    let actAs = '';
    storageGetMock.mockImplementation((key: string) => (key === 'actAsUserId' ? actAs : ''));
    loadAllYearDataMock.mockImplementation(async () => {
      actAs = 'anderer';
      return { vorgabenU: { Pers: { Vorname: 'Fremd' } }, datenGeld: {}, timestamps: {} };
    });

    expect(await loadUserDaten(3, 2026)).toBe(true);

    expect(storageSetMock).not.toHaveBeenCalled();
    expect(storageSetWithTimestampMock).not.toHaveBeenCalled();
    expect(createSnackBarMock).not.toHaveBeenCalled();
    storageGetMock.mockReset();
  });

  it.each([
    ['beim Befuellen der Einstellungen', generateEingabeMaskeEinstellungenMock, false],
    ['beim Aufbau der Tabs', updateTabVisibilityMock, true],
  ])('zeigt nach einem Abmelden %s nichts mehr vom vorherigen Benutzer', async (_wann, schritt, tabsAktualisiert) => {
    let benutzer = 'alt';
    storageCheckMock.mockReturnValue(false);
    storageGetMock.mockImplementation((key: string) => (key === 'Benutzer' ? benutzer : undefined));
    loadAllYearDataMock.mockResolvedValue({
      vorgabenU: { Pers: { Vorname: 'Otto' }, Einstellungen: { aktivierteTabs: [] } },
      datenGeld: {},
      timestamps: {},
    });
    schritt.mockImplementationOnce(() => {
      benutzer = '';
    });

    expect(await loadUserDaten(3, 2026)).toBe(true);

    expect(updateTabVisibilityMock).toHaveBeenCalledTimes(tabsAktualisiert ? 1 : 0);
    expect(createSnackBarMock).not.toHaveBeenCalled();
    expect(isNavigationSichtbar()).toBe(false);
    storageGetMock.mockReset();
  });

  it('zeigt Fehler-Snackbar wenn loadAllYearData fehlschlaegt', async () => {
    loadAllYearDataMock.mockImplementation(async () => {
      throw new Error('offline');
    });

    await loadUserDaten(3, 2026);

    expect(createSnackBarMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
    expect(clearLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
    expect(storageSetMock).not.toHaveBeenCalled();
  });

  it('unterdrückt die generische Server-Snackbar bei ungültiger Session', async () => {
    loadAllYearDataMock.mockImplementation(async () => {
      throw new Error('Session ungültig oder abgemeldet');
    });

    await loadUserDaten(3, 2026);

    expect(createSnackBarMock).not.toHaveBeenCalled();
    expect(clearLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
  });

  it('laedt Daten, setzt Storage und aktualisiert UI im Erfolgsfall ohne Konflikte', async () => {
    const loadBZ = vi.fn();
    const loadBE = vi.fn();
    const loadE = vi.fn();
    const loadN = vi.fn();
    const loadVE = vi.fn();
    createTable('tableBZ', loadBZ);
    createTable('tableBE', loadBE);
    createTable('tableE', loadE);
    createTable('tableN', loadN);
    createTable('tableVE', loadVE);

    const vorgabenU = {
      Pers: { Vorname: 'Otto' },
      VorgabenB: { A: { Name: 'A' } },
      Einstellungen: { aktivierteTabs: ['Bereitschaft'] },
    };

    const loaded = {
      vorgabenU,
      datenGeld: { a: 1 },
      BZ: { 3: [{ bz: 1 }] },
      BE: { 3: [{ be: 1 }] },
      EWT: { 3: [{ ewt: 1 }] },
      N: { 3: [{ n: 1 }] },
      timestamps: {
        VorgabenU: '2026-01-01T00:00:00.000Z',
        dataBZ: '2026-01-01T00:00:00.000Z',
        dataBE: '2026-01-01T00:00:00.000Z',
        dataE: '2026-01-01T00:00:00.000Z',
        dataN: '2026-01-01T00:00:00.000Z',
      },
    };

    loadAllYearDataMock.mockResolvedValue(loaded);
    storageCheckMock.mockReturnValue(false);
    storageGetMock.mockReturnValue(undefined);
    storageGetTimestampMock.mockReturnValue(0);

    aktualisiereBerechnungMock.mockReturnValue({ calc: true });

    await loadUserDaten(3, 2026);

    expect(storageSetWithTimestampMock).toHaveBeenCalledWith(
      'VorgabenU',
      vorgabenU,
      Date.parse('2026-01-01T00:00:00.000Z'),
    );
    expect(storageSetMock).toHaveBeenCalledWith('VorgabenGeld', loaded.datenGeld);
    expect(updateTabVisibilityMock).toHaveBeenCalledWith(['Bereitschaft']);

    expect(generateTableBerechnungMock).toHaveBeenCalledWith({ calc: true }, loaded.datenGeld);
    expect(generateEingabeMaskeEinstellungenMock).toHaveBeenCalledWith(vorgabenU);

    // Bug 3: Pending AutoSave-Timer müssen vor dem Laden abgebrochen werden.
    expect(cancelAllPendingMock).toHaveBeenCalled();

    expect(loadBZ).toHaveBeenCalledWith([{ bz: 1 }]);
    expect(loadBE).toHaveBeenCalledWith([{ be: 1 }]);
    expect(loadE).toHaveBeenCalledWith([{ ewt: 1 }]);
    expect(loadN).toHaveBeenCalledWith([{ n: 1 }]);
    // Die Bereitschafts-Vorgaben (`#tableVE`) laedt der Einstellungen-Slot der Bereitschaft (`read`), siehe Bereitschaft.einstellungen.test.tsx.

    expect(buttonDisableMock).toHaveBeenCalledWith(false);
    expect(clearLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
    expect(createSnackBarMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));
    expect(isNavigationSichtbar()).toBe(true);
  });

  it('nutzt Serverdaten wenn lokale Ressourcen zwar neuer wirken, aber keine _id enthalten', async () => {
    const loadBZ = vi.fn();
    const loadBE = vi.fn();
    const loadE = vi.fn();
    const loadN = vi.fn();
    const loadVE = vi.fn();
    createTable('tableBZ', loadBZ);
    createTable('tableBE', loadBE);
    createTable('tableE', loadE);
    createTable('tableN', loadN);
    createTable('tableVE', loadVE);

    const loaded = {
      vorgabenU: {
        Pers: { Vorname: 'ServerOtto' },
        VorgabenB: { A: { Name: 'Server' } },
        Einstellungen: { aktivierteTabs: ['Bereitschaft', 'EWT'] },
      },
      datenGeld: { a: 3 },
      BZ: { 3: [{ _id: 'bz-server', bz: 'server' }] },
      BE: { 3: [{ _id: 'be-server', be: 'server' }] },
      EWT: { 3: [{ _id: 'ewt-server', ewt: 'server' }] },
      N: { 3: [{ _id: 'n-server', n: 'server' }] },
      timestamps: {
        VorgabenU: '2026-03-01T00:00:00.000Z',
        dataBZ: '2026-03-01T00:00:00.000Z',
        dataBE: '2026-03-01T00:00:00.000Z',
        dataE: '2026-03-01T00:00:00.000Z',
        dataN: '2026-03-01T00:00:00.000Z',
      },
    };

    loadAllYearDataMock.mockResolvedValue(loaded);
    storageCheckMock.mockImplementation((key: string) =>
      ['VorgabenU', 'dataBZ', 'dataBE', 'dataE', 'dataN'].includes(key),
    );
    storageGetMock.mockImplementation((key: string) => {
      if (key === 'VorgabenU') return loaded.vorgabenU;
      if (key === 'dataBZ') return [{ bz: 'server' }];
      if (key === 'dataBE') return [{ be: 'server' }];
      if (key === 'dataE') return [{ ewt: 'server' }];
      if (key === 'dataN') return [{ n: 'server' }];
      return undefined;
    });
    storageGetTimestampMock.mockReturnValue(Date.parse('2026-04-01T00:00:00.000Z'));

    aktualisiereBerechnungMock.mockReturnValue({ calc: true });

    await loadUserDaten(3, 2026);

    expect(storageSetWithTimestampMock).toHaveBeenCalledWith(
      'dataBZ',
      loaded.BZ,
      Date.parse('2026-03-01T00:00:00.000Z'),
    );
    expect(storageSetWithTimestampMock).toHaveBeenCalledWith(
      'dataBE',
      loaded.BE,
      Date.parse('2026-03-01T00:00:00.000Z'),
    );
    expect(storageSetWithTimestampMock).toHaveBeenCalledWith(
      'dataE',
      loaded.EWT,
      Date.parse('2026-03-01T00:00:00.000Z'),
    );
    expect(storageSetWithTimestampMock).toHaveBeenCalledWith('dataN', loaded.N, Date.parse('2026-03-01T00:00:00.000Z'));

    expect(loadBZ).toHaveBeenCalledWith([{ _id: 'bz-server', bz: 'server' }]);
    expect(loadBE).toHaveBeenCalledWith([{ _id: 'be-server', be: 'server' }]);
    expect(loadE).toHaveBeenCalledWith([{ _id: 'ewt-server', ewt: 'server' }]);
    expect(loadN).toHaveBeenCalledWith([{ _id: 'n-server', n: 'server' }]);
  });

  it('fragt bei abweichender Array-Laenge nach und zeigt Unterschiede pro Monat', async () => {
    const loadBZ = vi.fn();
    const loadBE = vi.fn();
    const loadE = vi.fn();
    const loadN = vi.fn();
    const loadVE = vi.fn();
    createTable('tableBZ', loadBZ);
    createTable('tableBE', loadBE);
    createTable('tableE', loadE);
    createTable('tableN', loadN);
    createTable('tableVE', loadVE);

    const loaded = {
      vorgabenU: {
        Pers: { Vorname: 'ServerOtto' },
        VorgabenB: { A: { Name: 'Server' } },
        Einstellungen: { aktivierteTabs: ['Bereitschaft', 'EWT'] },
      },
      datenGeld: { a: 4 },
      BZ: [
        { _id: 'bz-1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'server-1' },
        { _id: 'bz-2', Beginn: '2026-04-01T08:00:00.000Z', bz: 'server-2' },
      ],
      BE: { 3: [{ be: 'server' }] },
      EWT: { 3: [{ ewt: 'server' }] },
      N: { 3: [{ n: 'server' }] },
      timestamps: {
        VorgabenU: '2026-03-01T00:00:00.000Z',
        dataBZ: '2026-03-01T00:00:00.000Z',
        dataBE: '2026-03-01T00:00:00.000Z',
        dataE: '2026-03-01T00:00:00.000Z',
        dataN: '2026-03-01T00:00:00.000Z',
      },
    };

    loadAllYearDataMock.mockResolvedValue(loaded);
    storageCheckMock.mockImplementation((key: string) =>
      ['VorgabenU', 'dataBZ', 'dataBE', 'dataE', 'dataN'].includes(key),
    );
    storageGetMock.mockImplementation((key: string) => {
      if (key === 'VorgabenU') return loaded.vorgabenU;
      if (key === 'dataBZ') return [{ _id: 'bz-1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'server-1' }];
      if (key === 'dataBE') return loaded.BE;
      if (key === 'dataE') return loaded.EWT;
      if (key === 'dataN') return loaded.N;
      return undefined;
    });
    storageGetTimestampMock.mockReturnValue(Date.parse('2026-04-01T00:00:00.000Z'));

    aktualisiereBerechnungMock.mockReturnValue({ calc: true });

    await loadUserDaten(3, 2026);

    expect(storageSetWithTimestampMock).not.toHaveBeenCalledWith(
      'dataBZ',
      loaded.BZ,
      Date.parse('2026-03-01T00:00:00.000Z'),
    );
    expect(storageSetMock).toHaveBeenCalledWith(
      'dataServer',
      expect.objectContaining({
        BZ: loaded.BZ,
      }),
    );
    // Bei Längenmismatch sollte die Tabelle mit lokalen Daten geladen werden
    expect(loadBZ).toHaveBeenCalledWith([{ _id: 'bz-1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'server-1' }]);

    const infoCall = createSnackBarMock.mock.calls.find(([config]) => config?.status === 'info');
    expect(infoCall).toBeDefined();
    expect(infoCall?.[0]?.message).toContain('Bereitschaftszeit');
    expect(infoCall?.[0]?.message).toContain('Apr');
  });

  it('zeigt EWT-Unterschiede ueber alle Monate (Buchungstag) an', async () => {
    const loadBZ = vi.fn();
    const loadBE = vi.fn();
    const loadE = vi.fn();
    const loadN = vi.fn();
    const loadVE = vi.fn();
    createTable('tableBZ', loadBZ);
    createTable('tableBE', loadBE);
    createTable('tableE', loadE);
    createTable('tableN', loadN);
    createTable('tableVE', loadVE);

    const loaded = {
      vorgabenU: {
        Pers: { Vorname: 'ServerOtto' },
        VorgabenB: { A: { Name: 'Server' } },
        Einstellungen: { aktivierteTabs: ['Bereitschaft', 'EWT'] },
      },
      datenGeld: { a: 5 },
      BZ: [{ Beginn: '2026-03-01T08:00:00.000Z', bz: 'server-1' }],
      BE: [{ Tag: '01.03.2026', be: 'server' }],
      EWT: [
        { _id: 'e-1', Tag: '2026-03-31', Buchungstag: '2026-04-01', ewt: 'server-1' },
        { _id: 'e-2', Tag: '2026-05-02', Buchungstag: '2026-05-02', ewt: 'server-2' },
      ],
      N: [{ Tag: '01.03.2026', n: 'server' }],
      timestamps: {
        VorgabenU: '2026-03-01T00:00:00.000Z',
        dataBZ: '2026-03-01T00:00:00.000Z',
        dataBE: '2026-03-01T00:00:00.000Z',
        dataE: '2026-03-01T00:00:00.000Z',
        dataN: '2026-03-01T00:00:00.000Z',
      },
    };

    loadAllYearDataMock.mockResolvedValue(loaded);
    storageCheckMock.mockImplementation((key: string) =>
      ['VorgabenU', 'dataBZ', 'dataBE', 'dataE', 'dataN'].includes(key),
    );
    storageGetMock.mockImplementation((key: string) => {
      if (key === 'VorgabenU') return loaded.vorgabenU;
      if (key === 'dataBZ') return loaded.BZ;
      if (key === 'dataBE') return loaded.BE;
      if (key === 'dataE') return [{ _id: 'e-1', Tag: '2026-03-31', Buchungstag: '2026-04-01', ewt: 'local-1' }];
      if (key === 'dataN') return loaded.N;
      return undefined;
    });
    storageGetTimestampMock.mockReturnValue(Date.parse('2026-04-01T00:00:00.000Z'));

    aktualisiereBerechnungMock.mockReturnValue({ calc: true });

    await loadUserDaten(3, 2026);

    const infoCall = createSnackBarMock.mock.calls.find(([config]) => config?.status === 'info');
    expect(infoCall).toBeDefined();
    expect(infoCall?.[0]?.message).toContain('EWT');
    expect(infoCall?.[0]?.message).toContain('Mai');
  });

  it('erkennt Konflikte bei neueren Serverdaten und verarbeitet beide Snackbar-Actions', async () => {
    const loadBZ = vi.fn();
    const loadBE = vi.fn();
    const loadE = vi.fn();
    const loadN = vi.fn();
    const loadVE = vi.fn();
    createTable('tableBZ', loadBZ);
    createTable('tableBE', loadBE);
    createTable('tableE', loadE);
    createTable('tableN', loadN);
    createTable('tableVE', loadVE);

    const serverVorgabenU = {
      Pers: { Vorname: 'ServerOtto' },
      VorgabenB: { A: { Name: 'Server' } },
      Einstellungen: { aktivierteTabs: ['Bereitschaft', 'EWT'] },
    };
    const localVorgabenU = {
      Pers: { Vorname: 'LocalOtto' },
      VorgabenB: { A: { Name: 'Local' } },
      Einstellungen: { aktivierteTabs: ['Bereitschaft'] },
    };

    const localBZ = { 3: [{ bz: 'local' }] };
    const localBE = { 3: [{ be: 'local' }] };
    const localEWT = { 3: [{ ewt: 'local' }] };
    const localN = { 3: [{ n: 'local' }] };

    const loaded = {
      vorgabenU: serverVorgabenU,
      datenGeld: { a: 2 },
      BZ: { 3: [{ bz: 'server' }] },
      BE: { 3: [{ be: 'server' }] },
      EWT: { 3: [{ ewt: 'server' }] },
      N: { 3: [{ n: 'server' }] },
      timestamps: {
        VorgabenU: '2026-02-01T00:00:00.000Z',
        dataBZ: '2026-02-01T00:00:00.000Z',
        dataBE: '2026-02-01T00:00:00.000Z',
        dataE: '2026-02-01T00:00:00.000Z',
        dataN: '2026-02-01T00:00:00.000Z',
      },
    };

    loadAllYearDataMock.mockResolvedValue(loaded);
    storageCheckMock.mockImplementation((key: string) =>
      ['dataServer', 'VorgabenU', 'dataBZ', 'dataBE', 'dataE', 'dataN'].includes(key),
    );
    storageGetMock.mockImplementation((key: string) => {
      if (key === 'dataServer') return {};
      if (key === 'VorgabenU') return localVorgabenU;
      if (key === 'dataBZ') return localBZ;
      if (key === 'dataBE') return localBE;
      if (key === 'dataE') return localEWT;
      if (key === 'dataN') return localN;
      return undefined;
    });
    // Lokaler Timestamp älter als Server → Server überschreibt
    storageGetTimestampMock.mockReturnValue(Date.parse('2026-01-01T00:00:00.000Z'));

    aktualisiereBerechnungMock.mockReturnValue({ calc: true });

    await loadUserDaten(3, 2026);

    // Server ist neuer → alle Ressourcen werden via setWithTimestamp gespeichert
    const feb = Date.parse('2026-02-01T00:00:00.000Z');
    expect(storageSetWithTimestampMock).toHaveBeenCalledWith('VorgabenU', serverVorgabenU, feb);
    expect(storageSetWithTimestampMock).toHaveBeenCalledWith('dataBZ', loaded.BZ, feb);
    expect(storageSetWithTimestampMock).toHaveBeenCalledWith('dataBE', loaded.BE, feb);
    expect(storageSetWithTimestampMock).toHaveBeenCalledWith('dataE', loaded.EWT, feb);
    expect(storageSetWithTimestampMock).toHaveBeenCalledWith('dataN', loaded.N, feb);

    expect(storageSetMock).toHaveBeenCalledWith('VorgabenGeld', loaded.datenGeld);

    // Tabellen werden geladen (Server überschreibt)
    // Die Bereitschafts-Vorgaben (`#tableVE`) laedt der Einstellungen-Slot der Bereitschaft (`read`), siehe Bereitschaft.einstellungen.test.tsx.
    expect(loadBZ).toHaveBeenCalledWith([{ bz: 'server' }]);
    expect(loadBE).toHaveBeenCalledWith([{ be: 'server' }]);
    expect(loadE).toHaveBeenCalledWith([{ ewt: 'server' }]);
    expect(loadN).toHaveBeenCalledWith([{ n: 'server' }]);

    expect(buttonDisableMock).toHaveBeenCalledWith(false);
    expect(clearLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
    expect(createSnackBarMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));
  });

  it('zeigt Review-Banner und deaktiviert AutoSave bei "Lokale Daten behalten"', async () => {
    const loadBZ = vi.fn();
    const loadBE = vi.fn();
    const loadE = vi.fn();
    const loadN = vi.fn();
    const loadVE = vi.fn();
    const bzInstance = createTable('tableBZ', loadBZ);
    createTable('tableBE', loadBE);
    createTable('tableE', loadE);
    createTable('tableN', loadN);
    createTable('tableVE', loadVE);

    // Lokal: 3 BZ-Zeilen für März, Server: 2 BZ-Zeilen
    // -> eine lokale fehlt auf dem Server, eine serverseitig extra
    const localBZ = [
      { _id: 'bz-local-1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'local-1' },
      { _id: 'bz-local-extra', Beginn: '2026-03-22T08:00:00.000Z', bz: 'local-extra' },
      { _id: 'bz-local-extra-2', Beginn: '2026-03-25T08:00:00.000Z', bz: 'local-extra-2' },
    ];
    const serverBZ = [
      { _id: 'bz-local-1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'local-1' },
      { _id: 'bz-server-extra', Beginn: '2026-03-15T08:00:00.000Z', bz: 'server-extra' },
    ];

    const loaded = {
      vorgabenU: {
        Pers: { Vorname: 'Otto' },
        VorgabenB: { A: { Name: 'A' } },
        Einstellungen: { aktivierteTabs: ['Bereitschaft'] },
      },
      datenGeld: { a: 1 },
      BZ: serverBZ,
      BE: { 3: [] },
      EWT: { 3: [] },
      N: { 3: [] },
      timestamps: {
        VorgabenU: '2026-01-01T00:00:00.000Z',
        dataBZ: '2026-01-01T00:00:00.000Z',
        dataBE: '2026-01-01T00:00:00.000Z',
        dataE: '2026-01-01T00:00:00.000Z',
        dataN: '2026-01-01T00:00:00.000Z',
      },
    };

    loadAllYearDataMock.mockResolvedValue(loaded);
    storageCheckMock.mockImplementation((key: string) =>
      ['dataBZ', 'VorgabenU', 'dataBE', 'dataE', 'dataN'].includes(key),
    );
    storageGetMock.mockImplementation((key: string) => {
      if (key === 'dataBZ') return localBZ;
      if (key === 'VorgabenU') return loaded.vorgabenU;
      if (key === 'dataBE') return [];
      if (key === 'dataE') return [];
      if (key === 'dataN') return [];
      return undefined;
    });
    storageGetTimestampMock.mockReturnValue(Date.parse('2026-04-01T00:00:00.000Z'));
    aktualisiereBerechnungMock.mockReturnValue({});

    await loadUserDaten(3, 2026);

    // Mismatch-Snackbar wurde gezeigt
    const infoCall = createSnackBarMock.mock.calls.find(([c]) => c?.status === 'info');
    expect(infoCall).toBeDefined();

    // "Vergleichen & manuell speichern" Action auslösen
    const actions = infoCall?.[0]?.actions as Array<{ text: string; function: () => void }>;
    const compareAction = actions?.find(a => a.text.includes('Vergleichen & manuell speichern'));
    expect(compareAction).toBeDefined();

    // Mock-Tabellenzustand wie nach rows.load(localBZ)
    bzInstance.rows.array = localBZ.map(row => ({
      _id: row._id,
      _state: 'unchanged',
      cells: row,
      CustomTable: bzInstance,
      columns: bzInstance.columns,
    }));

    compareAction!.function();

    // Review-Banner wird angezeigt
    const bannerMount = document.getElementById('conflictReviewBannerMount');
    expect(bannerMount?.hasChildNodes()).toBe(true);

    // Banner-Text enthält die betroffene Ressource
    expect(bannerMount?.textContent).toContain('Bereitschaftszeit');

    // bzInstance.rows.array enthält das serverseitige Extra als deleted
    const deletedRow = bzInstance.rows.array.find(r => r._id === 'bz-server-extra');
    expect(deletedRow).toBeDefined();
    expect(deletedRow?._state).toBe('deleted');

    // Lokales Extra ohne Server-Gegenstück wird neu angelegt (new, ohne alte _id): ein Delete der unbekannten
    // _id scheitert serverseitig mit "nicht gefunden", die Eingabe ginge so nie ueber.
    expect(bzInstance.rows.array.find(r => r._id === 'bz-local-extra')).toBeUndefined();
    const recreatedLocalRow = bzInstance.rows.array.find(r => r._state === 'new');
    expect(recreatedLocalRow).toBeDefined();
    expect(recreatedLocalRow?.cells.bz).toBe('local-extra');

    // clearLoading wurde beim Snackbar-Dismiss aufgerufen und UI waehrend Review gesperrt
    expect(clearLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
    expect(buttonDisableMock).toHaveBeenCalledWith(true);

    // "Jetzt speichern" klicken → Banner wird ausgeblendet
    const saveBtn = bannerMount?.querySelector('button') as HTMLButtonElement;
    saveBtn.click();
    await new Promise(resolve => setTimeout(resolve, 10)); // async flush

    expect(bannerMount?.hasChildNodes()).toBe(false);
    expect(buttonDisableMock).toHaveBeenCalledWith(false);
  });

  it('ruft overwriteUserDaten auf wenn "Serverdaten übernehmen" Action ausgeführt wird', async () => {
    const loadBZ = vi.fn();
    createTable('tableBZ', loadBZ);
    createTable('tableBE', vi.fn());
    createTable('tableE', vi.fn());
    createTable('tableN', vi.fn());
    createTable('tableVE', vi.fn());

    // 2 server items vs 1 local item → Längenmismatch → Konflikt-Snackbar
    const loaded = {
      vorgabenU: { Pers: { Vorname: 'S' }, VorgabenB: {}, Einstellungen: { aktivierteTabs: [] } },
      datenGeld: {},
      BZ: [
        { _id: 'bz-1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'server-1' },
        { _id: 'bz-2', Beginn: '2026-03-15T08:00:00.000Z', bz: 'server-2' },
      ],
      BE: { 3: [] },
      EWT: { 3: [] },
      N: { 3: [] },
      timestamps: {
        VorgabenU: '2026-03-01T00:00:00.000Z',
        dataBZ: '2026-03-01T00:00:00.000Z',
        dataBE: '2026-03-01T00:00:00.000Z',
        dataE: '2026-03-01T00:00:00.000Z',
        dataN: '2026-03-01T00:00:00.000Z',
      },
    };

    loadAllYearDataMock.mockResolvedValue(loaded);
    storageCheckMock.mockImplementation((key: string) =>
      ['dataBZ', 'VorgabenU', 'dataBE', 'dataE', 'dataN'].includes(key),
    );
    storageGetMock.mockImplementation((key: string) => {
      if (key === 'dataBZ') return [{ _id: 'bz-1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'local-1' }];
      if (key === 'VorgabenU') return loaded.vorgabenU;
      return [];
    });
    storageGetTimestampMock.mockReturnValue(Date.parse('2026-04-01T00:00:00.000Z'));
    aktualisiereBerechnungMock.mockReturnValue({});

    await loadUserDaten(3, 2026);

    const infoCall = createSnackBarMock.mock.calls.find(([c]) => c?.status === 'info');
    expect(infoCall).toBeDefined();

    const actions = infoCall?.[0]?.actions as Array<{ text: string; function: () => void | Promise<void> }>;
    const overwriteAction = actions?.find(a => a.text.includes('Serverdaten übernehmen'));
    expect(overwriteAction).toBeDefined();

    await overwriteAction!.function();

    expect(overwriteUserDatenMock).toHaveBeenCalledTimes(1);
    expect(clearLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
    expect(buttonDisableMock).toHaveBeenCalledWith(false);
  });

  it('dispatcht data:changed-Events für geänderte Ressourcen bei "Lokale Daten behalten"', async () => {
    createTable('tableBZ', vi.fn());
    createTable('tableBE', vi.fn());
    createTable('tableE', vi.fn());
    createTable('tableN', vi.fn());
    createTable('tableVE', vi.fn());

    const loaded = {
      vorgabenU: { Pers: { Vorname: 'S' }, VorgabenB: {}, Einstellungen: { aktivierteTabs: [] } },
      datenGeld: {},
      BZ: [{ _id: 'bz-1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'server-1' }],
      BE: { 3: [] },
      EWT: { 3: [] },
      N: { 3: [] },
      timestamps: {
        VorgabenU: '2026-03-01T00:00:00.000Z',
        dataBZ: '2026-03-01T00:00:00.000Z',
        dataBE: '2026-03-01T00:00:00.000Z',
        dataE: '2026-03-01T00:00:00.000Z',
        dataN: '2026-03-01T00:00:00.000Z',
      },
    };

    loadAllYearDataMock.mockResolvedValue(loaded);
    storageCheckMock.mockImplementation((key: string) =>
      ['dataBZ', 'VorgabenU', 'dataBE', 'dataE', 'dataN'].includes(key),
    );
    storageGetMock.mockImplementation((key: string) => {
      if (key === 'dataBZ')
        return [
          { _id: 'bz-1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'local-1' },
          { _id: 'bz-2', Beginn: '2026-03-10T08:00:00.000Z', bz: 'local-2' },
        ];
      if (key === 'VorgabenU') return loaded.vorgabenU;
      return [];
    });
    storageGetTimestampMock.mockReturnValue(Date.parse('2026-04-01T00:00:00.000Z'));
    aktualisiereBerechnungMock.mockReturnValue({});

    await loadUserDaten(3, 2026);

    const infoCall = createSnackBarMock.mock.calls.find(([c]) => c?.status === 'info');
    expect(infoCall).toBeDefined();

    const actions = infoCall?.[0]?.actions as Array<{ text: string; function: () => void }>;
    const keepLocalAction = actions?.find(a => a.text.includes('Lokale Daten behalten'));
    expect(keepLocalAction).toBeDefined();

    await keepLocalAction!.function();

    expect(flushAllMock).toHaveBeenCalled();
    expect(storageRemoveMock).toHaveBeenCalledWith('dataServer');
    expect(clearLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
    expect(buttonDisableMock).toHaveBeenCalledWith(false);
  });

  it('laesst den conflictReviewBanner stehen, wenn das neue Laden scheitert', async () => {
    const bannerMount = document.getElementById('conflictReviewBannerMount')!;
    showConflictReviewBanner(bannerMount, [{ name: 'BZ', months: [3] }], async () => {
      return;
    });

    expect(bannerMount.hasChildNodes()).toBe(true); // Precondition

    loadAllYearDataMock.mockImplementation(async () => {
      throw new Error('offline');
    });

    await loadUserDaten(3, 2026);

    expect(bannerMount.hasChildNodes()).toBe(true);
    hideConflictReviewBanner(bannerMount);
    expect(clearLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
  });

  it('verarbeitet Konflikte für BE, EWT und N bei "Lokale Daten behalten"', async () => {
    createTable('tableBZ', vi.fn());
    const beInstance = createTable('tableBE', vi.fn());
    const eInstance = createTable('tableE', vi.fn());
    const nInstance = createTable('tableN', vi.fn());
    createTable('tableVE', vi.fn());

    const localBE = [{ _id: 'be-local-1', Tag: '15.03.2026', be: 'local-1' }];
    const serverBE = [
      { _id: 'be-local-1', Tag: '15.03.2026', be: 'local-1' },
      { _id: 'be-server-extra', Tag: '20.03.2026', be: 'server-extra' },
    ];

    const localEWT = [{ _id: 'e-local-1', Tag: '2026-03-10', ewt: 'local-1' }];
    const serverEWT = [
      { _id: 'e-local-1', Tag: '2026-03-10', ewt: 'local-1' },
      { _id: 'e-server-extra', Tag: '2026-03-20', ewt: 'server-extra' },
    ];

    const localN = [{ _id: 'n-local-1', Tag: '15.03.2026', n: 'local-1' }];
    const serverN = [
      { _id: 'n-local-1', Tag: '15.03.2026', n: 'local-1' },
      { _id: 'n-server-extra', Tag: '20.03.2026', n: 'server-extra' },
    ];

    const loaded = {
      vorgabenU: { Pers: { Vorname: 'Otto' }, VorgabenB: { A: { Name: 'A' } }, Einstellungen: { aktivierteTabs: [] } },
      datenGeld: {},
      BZ: [{ Beginn: '2026-03-01T08:00:00.000Z', bz: 'server-1' }],
      BE: serverBE,
      EWT: serverEWT,
      N: serverN,
      timestamps: {
        VorgabenU: '2026-03-01T00:00:00.000Z',
        dataBZ: '2026-03-01T00:00:00.000Z',
        dataBE: '2026-03-01T00:00:00.000Z',
        dataE: '2026-03-01T00:00:00.000Z',
        dataN: '2026-03-01T00:00:00.000Z',
      },
    };

    loadAllYearDataMock.mockResolvedValue(loaded);
    storageCheckMock.mockImplementation((key: string) =>
      ['VorgabenU', 'dataBZ', 'dataBE', 'dataE', 'dataN'].includes(key),
    );
    storageGetMock.mockImplementation((key: string) => {
      if (key === 'VorgabenU') return loaded.vorgabenU;
      if (key === 'dataBZ') return loaded.BZ;
      if (key === 'dataBE') return localBE;
      if (key === 'dataE') return localEWT;
      if (key === 'dataN') return localN;
      return undefined;
    });
    storageGetTimestampMock.mockReturnValue(Date.parse('2026-04-01T00:00:00.000Z'));
    aktualisiereBerechnungMock.mockReturnValue({});

    await loadUserDaten(3, 2026);

    const infoCall = createSnackBarMock.mock.calls.find(([c]) => c?.status === 'info');
    expect(infoCall).toBeDefined();
    const actions = infoCall?.[0]?.actions as Array<{ text: string; function: () => void | Promise<void> }>;
    const keepLocalAction = actions?.find(a => a.text.includes('Lokale Daten behalten'));
    expect(keepLocalAction).toBeDefined();

    // Mock-Tabellenzustand wie nach rows.load(local*)
    beInstance.rows.array = localBE.map(row => ({
      _id: row._id,
      _state: 'unchanged',
      cells: row,
      CustomTable: beInstance,
      columns: beInstance.columns,
    }));
    eInstance.rows.array = localEWT.map(row => ({
      _id: row._id,
      _state: 'unchanged',
      cells: row,
      CustomTable: eInstance,
      columns: eInstance.columns,
    }));
    nInstance.rows.array = localN.map(row => ({
      _id: row._id,
      _state: 'unchanged',
      cells: row,
      CustomTable: nInstance,
      columns: nInstance.columns,
    }));

    await keepLocalAction!.function();

    expect(flushAllMock).toHaveBeenCalled();
    expect(storageRemoveMock).toHaveBeenCalledWith('dataServer');

    const beDeleted = beInstance.rows.array.find(r => r._id === 'be-server-extra');
    expect(beDeleted).toBeDefined();
    expect(beDeleted?._state).toBe('deleted');

    const eDeleted = eInstance.rows.array.find(r => r._id === 'e-server-extra');
    expect(eDeleted).toBeDefined();
    expect(eDeleted?._state).toBe('deleted');

    const nDeleted = nInstance.rows.array.find(r => r._id === 'n-server-extra');
    expect(nDeleted).toBeDefined();
    expect(nDeleted?._state).toBe('deleted');

    expect(clearLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
    expect(buttonDisableMock).toHaveBeenCalledWith(false);
  });

  it('verarbeitet Konflikte für BE, EWT und N bei "Vergleichen & manuell speichern"', async () => {
    createTable('tableBZ', vi.fn());
    const beInstance = createTable('tableBE', vi.fn());
    const eInstance = createTable('tableE', vi.fn());
    const nInstance = createTable('tableN', vi.fn());
    createTable('tableVE', vi.fn());

    const localBE = [{ _id: 'be-local-1', Tag: '15.03.2026', be: 'local-1' }];
    const serverBE = [
      { _id: 'be-local-1', Tag: '15.03.2026', be: 'local-1' },
      { _id: 'be-server-extra', Tag: '20.03.2026', be: 'server-extra' },
    ];

    const localEWT = [{ _id: 'e-local-1', Tag: '2026-03-10', ewt: 'local-1' }];
    const serverEWT = [
      { _id: 'e-local-1', Tag: '2026-03-10', ewt: 'local-1' },
      { _id: 'e-server-extra', Tag: '2026-03-20', ewt: 'server-extra' },
    ];

    const localN = [{ _id: 'n-local-1', Tag: '15.03.2026', n: 'local-1' }];
    const serverN = [
      { _id: 'n-local-1', Tag: '15.03.2026', n: 'local-1' },
      { _id: 'n-server-extra', Tag: '20.03.2026', n: 'server-extra' },
    ];

    const loaded = {
      vorgabenU: { Pers: { Vorname: 'Otto' }, VorgabenB: { A: { Name: 'A' } }, Einstellungen: { aktivierteTabs: [] } },
      datenGeld: {},
      BZ: [{ Beginn: '2026-03-01T08:00:00.000Z', bz: 'server-1' }],
      BE: serverBE,
      EWT: serverEWT,
      N: serverN,
      timestamps: {
        VorgabenU: '2026-03-01T00:00:00.000Z',
        dataBZ: '2026-03-01T00:00:00.000Z',
        dataBE: '2026-03-01T00:00:00.000Z',
        dataE: '2026-03-01T00:00:00.000Z',
        dataN: '2026-03-01T00:00:00.000Z',
      },
    };

    loadAllYearDataMock.mockResolvedValue(loaded);
    storageCheckMock.mockImplementation((key: string) =>
      ['VorgabenU', 'dataBZ', 'dataBE', 'dataE', 'dataN'].includes(key),
    );
    storageGetMock.mockImplementation((key: string) => {
      if (key === 'VorgabenU') return loaded.vorgabenU;
      if (key === 'dataBZ') return loaded.BZ;
      if (key === 'dataBE') return localBE;
      if (key === 'dataE') return localEWT;
      if (key === 'dataN') return localN;
      return undefined;
    });
    storageGetTimestampMock.mockReturnValue(Date.parse('2026-04-01T00:00:00.000Z'));
    aktualisiereBerechnungMock.mockReturnValue({});

    await loadUserDaten(3, 2026);

    const infoCall = createSnackBarMock.mock.calls.find(([c]) => c?.status === 'info');
    expect(infoCall).toBeDefined();
    const actions = infoCall?.[0]?.actions as Array<{ text: string; function: () => void | Promise<void> }>;
    const compareAction = actions?.find(a => a.text.includes('Vergleichen & manuell speichern'));
    expect(compareAction).toBeDefined();

    beInstance.rows.array = localBE.map(row => ({
      _id: row._id,
      _state: 'unchanged',
      cells: row,
      CustomTable: beInstance,
      columns: beInstance.columns,
    }));
    eInstance.rows.array = localEWT.map(row => ({
      _id: row._id,
      _state: 'unchanged',
      cells: row,
      CustomTable: eInstance,
      columns: eInstance.columns,
    }));
    nInstance.rows.array = localN.map(row => ({
      _id: row._id,
      _state: 'unchanged',
      cells: row,
      CustomTable: nInstance,
      columns: nInstance.columns,
    }));

    compareAction!.function();

    expect(setAutoSaveEnabledMock).toHaveBeenCalledWith(false);
    expect(buttonDisableMock).toHaveBeenCalledWith(true);

    const beDeleted = beInstance.rows.array.find(r => r._id === 'be-server-extra');
    expect(beDeleted).toBeDefined();
    expect(beDeleted?._state).toBe('deleted');

    const eDeleted = eInstance.rows.array.find(r => r._id === 'e-server-extra');
    expect(eDeleted).toBeDefined();
    expect(eDeleted?._state).toBe('deleted');

    const nDeleted = nInstance.rows.array.find(r => r._id === 'n-server-extra');
    expect(nDeleted).toBeDefined();
    expect(nDeleted?._state).toBe('deleted');

    expect(storageRemoveMock).toHaveBeenCalledWith('dataServer');
    expect(clearLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
  });

  describe('AutoSave waehrend des offenen Konfliktdialogs', () => {
    /** Konflikt in BZ: Server hat eine Zeile, die lokal fehlt; lokal liegt eine geaenderte Zeile (`modified`). */
    async function ladeMitKonflikt(profilOffen = false) {
      const loadBZ = vi.fn();
      const bzInstance = createTable('tableBZ', loadBZ);
      createTable('tableBE', vi.fn());
      createTable('tableE', vi.fn());
      createTable('tableN', vi.fn());
      createTable('tableVE', vi.fn());

      const localBZ = [{ _id: 'bz1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'lokal', __localState: 'modified' }];
      const serverBZ = [
        { _id: 'bz1', Beginn: '2026-03-01T08:00:00.000Z', bz: 'alt' },
        { _id: 'bz2', Beginn: '2026-03-15T08:00:00.000Z', bz: 'server-extra' },
      ];
      const loaded = {
        vorgabenU: {
          Pers: { Vorname: 'Otto' },
          VorgabenB: { A: { Name: 'A' } },
          Einstellungen: { aktivierteTabs: [] },
        },
        datenGeld: { a: 1 },
        BZ: serverBZ,
        BE: { 3: [] },
        EWT: { 3: [] },
        N: { 3: [] },
        timestamps: {
          VorgabenU: '2026-01-01T00:00:00.000Z',
          dataBZ: '2026-01-01T00:00:00.000Z',
          dataBE: '2026-01-01T00:00:00.000Z',
          dataE: '2026-01-01T00:00:00.000Z',
          dataN: '2026-01-01T00:00:00.000Z',
        },
      };
      loadAllYearDataMock.mockResolvedValue(loaded);
      storageCheckMock.mockImplementation(
        (key: string) =>
          ['dataBZ', 'VorgabenU', 'dataBE', 'dataE', 'dataN'].includes(key) ||
          (profilOffen && key === 'VorgabenUOffen'),
      );
      storageGetMock.mockImplementation((key: string) => {
        if (key === 'dataBZ') return localBZ;
        // Offene Profil-Aenderung von vor dem Server-Stand
        if (key === 'VorgabenUOffen') return Date.parse('2025-12-01T00:00:00.000Z');
        if (key === 'VorgabenU')
          return profilOffen ? { ...loaded.vorgabenU, Pers: { Vorname: 'Lokal' } } : loaded.vorgabenU;
        return key.startsWith('data') ? [] : undefined;
      });
      storageGetTimestampMock.mockReturnValue(Date.parse('2026-04-01T00:00:00.000Z'));
      aktualisiereBerechnungMock.mockReturnValue({});

      await loadUserDaten(3, 2026);

      const infoCall = createSnackBarMock.mock.calls.find(([c]) => c?.status === 'info');
      const actions = infoCall?.[0]?.actions as Array<{ text: string; function: () => void | Promise<void> }>;
      return { loadBZ, bzInstance, action: (teil: string) => actions.find(a => a.text.includes(teil))! };
    }

    it('sperrt AutoSave, bevor die Tabellen geladen werden (Rows.load meldet offene Zeilen sonst an AutoSave)', async () => {
      const { loadBZ } = await ladeMitKonflikt();

      const sperre = setAutoSaveEnabledMock.mock.calls.findIndex(([enabled]) => enabled === false);
      expect(sperre).toBeGreaterThanOrEqual(0);
      expect(setAutoSaveEnabledMock.mock.invocationCallOrder[sperre]).toBeLessThan(loadBZ.mock.invocationCallOrder[0]);
    });

    it('"Lokale Daten behalten" gibt AutoSave auf den vorherigen Wert frei, bevor gespeichert wird', async () => {
      const { action } = await ladeMitKonflikt();
      setAutoSaveEnabledMock.mockClear();

      await action('Lokale Daten behalten').function();

      expect(setAutoSaveEnabledMock).toHaveBeenCalledWith(true);
      expect(setAutoSaveEnabledMock.mock.invocationCallOrder[0]).toBeLessThan(flushAllMock.mock.invocationCallOrder[0]);
    });

    it('"Lokale Daten behalten" sendet auch offene Einstellungen', async () => {
      const { action } = await ladeMitKonflikt(true);
      flushResourceMock.mockClear();

      const message = createSnackBarMock.mock.calls.find(([c]) => c?.status === 'info')![0].message as string;
      expect(message).toContain('auf dem Server inzwischen geändert');
      await action('Lokale Daten behalten').function();

      expect(flushResourceMock).toHaveBeenCalledWith('settings');
    });

    it('behaelt die Sperre, wenn das naechste Laden scheitert', async () => {
      await ladeMitKonflikt();
      setAutoSaveEnabledMock.mockClear();
      loadAllYearDataMock.mockRejectedValue(new Error('offline'));

      await loadUserDaten(3, 2026);

      expect(setAutoSaveEnabledMock).not.toHaveBeenCalled();
      expect(istKonfliktOffen()).toBe(true);
    });

    it('schliesst die alte Konflikt-Meldung, sobald neue Daten geladen sind', async () => {
      const schliessen = vi.fn();
      createSnackBarMock.mockReturnValue({ Close: schliessen });
      await ladeMitKonflikt();
      expect(schliessen).not.toHaveBeenCalled();

      await loadUserDaten(3, 2026);

      expect(schliessen).toHaveBeenCalled();
      createSnackBarMock.mockReset();
    });

    it('raeumt beim Abmelden Meldung und Sperre weg', async () => {
      const schliessen = vi.fn();
      createSnackBarMock.mockReturnValue({ Close: schliessen });
      await ladeMitKonflikt();

      verwerfeKonflikt();

      expect(schliessen).toHaveBeenCalled();
      expect(istKonfliktOffen()).toBe(false);
      createSnackBarMock.mockReset();
    });

    it('gibt AutoSave nicht frei, wenn der Nutzer es selbst ausgeschaltet hatte', async () => {
      isAutoSaveEnabledMock.mockReturnValue(false);
      const { action } = await ladeMitKonflikt();
      setAutoSaveEnabledMock.mockClear();

      await action('Lokale Daten behalten').function();

      expect(setAutoSaveEnabledMock).toHaveBeenCalledWith(false);
      expect(setAutoSaveEnabledMock).not.toHaveBeenCalledWith(true);
      isAutoSaveEnabledMock.mockReturnValue(true);
    });

    it('"Serverdaten uebernehmen" gibt AutoSave frei', async () => {
      const { action } = await ladeMitKonflikt();
      setAutoSaveEnabledMock.mockClear();

      await action('Serverdaten übernehmen').function();

      expect(setAutoSaveEnabledMock).toHaveBeenCalledWith(true);
    });

    it('"Vergleichen": AutoSave bleibt gesperrt, "Uebernehmen" gibt es frei', async () => {
      await ladeMitKonflikt().then(({ action }) => action('Vergleichen').function());
      const bannerMount = document.getElementById('conflictReviewBannerMount');
      setAutoSaveEnabledMock.mockClear();

      (bannerMount?.querySelector('button') as HTMLButtonElement).click();
      await new Promise(resolve => setTimeout(resolve, 10));

      expect(setAutoSaveEnabledMock).toHaveBeenCalledWith(true);
    });

    it('"Vergleichen": "Uebernehmen" sendet auch offene Einstellungen', async () => {
      const { action } = await ladeMitKonflikt(true);
      await action('Vergleichen').function();
      flushResourceMock.mockClear();

      (document.querySelector('#conflictReviewBannerMount button') as HTMLButtonElement).click();
      await new Promise(resolve => setTimeout(resolve, 10));

      expect(flushResourceMock).toHaveBeenCalledWith('settings');
    });
  });

  it('sendet offline gespeicherte Einstellungen nach dem Laden ohne Konflikt', async () => {
    const lokal = { Pers: { Vorname: 'Neu' }, VorgabenB: {}, Einstellungen: {} };
    loadAllYearDataMock.mockResolvedValue({
      vorgabenU: { ...lokal, Pers: { Vorname: 'Alt' } },
      datenGeld: {},
      timestamps: { VorgabenU: '2026-01-01T00:00:00.000Z' },
    });
    storageCheckMock.mockImplementation((key: string) => key === 'VorgabenU' || key === 'VorgabenUOffen');
    storageGetMock.mockImplementation((key: string) => {
      if (key === 'VorgabenUOffen') return Date.parse('2026-02-01T00:00:00.000Z');
      return key === 'VorgabenU' ? lokal : undefined;
    });
    storageGetTimestampMock.mockReturnValue(0);

    await loadUserDaten(3, 2026);

    expect(scheduleAutoSaveMock).toHaveBeenCalledWith('settings');
  });
});
