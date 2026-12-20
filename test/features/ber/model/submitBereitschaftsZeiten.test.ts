import { beforeEach, describe, expect, it, vi } from 'bun:test';
import type { IDatenBZ } from '@/shared/types';
import Storage from '@/shared/lib/storage/Storage';

const {
  calculateBereitschaftsZeitenMock,
  tableToArrayMock,
  createSnackBarMock,
  publishDataChangedMock,
  setLoadingMock,
  clearLoadingMock,
  apiLoadYearMock,
  apiBulkMock,
} = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  calculateBereitschaftsZeitenMock: vi.fn(),
  tableToArrayMock: vi.fn(),
  createSnackBarMock: vi.fn(),
  publishDataChangedMock: vi.fn(),
  setLoadingMock: vi.fn(),
  clearLoadingMock: vi.fn(),
  apiLoadYearMock: vi.fn(),
  apiBulkMock: vi.fn(),
}));

vi.mock('@/features/ber/model', () => ({
  calculateBereitschaftsZeiten: calculateBereitschaftsZeitenMock,
}));
vi.mock('@/shared/lib/ressource/tableToArray', () => ({ default: tableToArrayMock }));
vi.mock('@/shared/ui/button-loading/setLoading', () => ({ default: setLoadingMock }));
vi.mock('@/shared/ui/button-loading/clearLoading', () => ({ default: clearLoadingMock }));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: createSnackBarMock }));
vi.mock('@/shared/lib/events/appEvents', () => ({ publishEvent: publishDataChangedMock }));
vi.mock('@/features/ber/model/backend', () => ({
  bereitschaftszeitraumApi: { loadYear: apiLoadYearMock, bulk: apiBulkMock },
}));

import submitBereitschaftsZeiten from '@/features/ber/model/submitBereitschaftsZeiten';
import { setBereitschaftRuntimeOverrides } from '@/features/ber/model/bereitschaftRuntimeOverrides';

// ─── helpers ────────────────────────────────────────────────────────────────

interface ModalInputs {
  bA?: string;
  bAT?: string;
  bE?: string;
  bET?: string;
  nacht?: boolean;
  nA?: string;
  nAT?: string;
  nE?: string;
  nET?: string;
}

function createModal(inputs: ModalInputs = {}): HTMLDivElement {
  const div = document.createElement('div');
  const add = (id: string, value: string, type = 'text') => {
    const el = document.createElement('input') as HTMLInputElement;
    el.id = id;
    el.type = type;
    el.value = value;
    div.appendChild(el);
    return el;
  };

  if (inputs.bA !== undefined) add('bA', inputs.bA);
  if (inputs.bAT !== undefined) add('bAT', inputs.bAT);
  if (inputs.bE !== undefined) add('bE', inputs.bE);
  if (inputs.bET !== undefined) add('bET', inputs.bET);
  if (inputs.nA !== undefined) add('nA', inputs.nA);
  if (inputs.nAT !== undefined) add('nAT', inputs.nAT);
  if (inputs.nE !== undefined) add('nE', inputs.nE);
  if (inputs.nET !== undefined) add('nET', inputs.nET);

  const nacht = document.createElement('input') as HTMLInputElement;
  nacht.id = 'nacht';
  nacht.type = 'checkbox';
  nacht.checked = inputs.nacht ?? false;
  div.appendChild(nacht);

  return div;
}

function createFullModal(overrides: ModalInputs = {}): HTMLDivElement {
  return createModal({
    bA: '2023-04-05',
    bAT: '15:45',
    bE: '2023-04-12',
    bET: '07:00',
    nacht: false,
    nA: '2023-04-05',
    nAT: '19:45',
    nE: '2023-04-12',
    nET: '06:15',
    ...overrides,
  });
}

function createTableBZMock() {
  return {
    instance: {
      rows: {
        load: vi.fn(),
        setFilter: vi.fn(),
      },
      drawRows: vi.fn(),
    },
  };
}

function createBZ(Beginn: string, Ende: string, id = '1'): IDatenBZ {
  return { _id: id, Beginn, Ende, Pause: 0 };
}

// ─── tests ──────────────────────────────────────────────────────────────────

describe('submitBereitschaftsZeiten', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    tableToArrayMock.mockReturnValue([]);
    setBereitschaftRuntimeOverrides(undefined);
  });

  it('wirft Fehler wenn Eingabe-Inputs fehlen', async () => {
    const modal = createModal({}); // no inputs at all
    const tableBZ = createTableBZMock();

    await expect(submitBereitschaftsZeiten(modal as never, tableBZ as never)).rejects.toThrow(
      'Input Element nicht gefunden',
    );
  });

  it('zeigt Fehler-Snackbar wenn Nacht-Anfang vor Bereitschafts-Anfang liegt', async () => {
    const modal = createFullModal({
      nacht: true,
      nA: '2023-04-04', // one day before bA
      nAT: '15:45',
    });
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 4);
    Storage.set('Jahr', 2023);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(createSnackBarMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error', message: expect.stringContaining('Nacht Anfang') }),
    );
    expect(publishDataChangedMock).not.toHaveBeenCalled();
  });

  it('zeigt Fehler-Snackbar wenn Nacht-Ende nach Bereitschafts-Ende liegt', async () => {
    const modal = createFullModal({
      nacht: true,
      nE: '2023-04-13', // one day after bE
      nET: '07:00',
    });
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 4);
    Storage.set('Jahr', 2023);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(createSnackBarMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error', message: expect.stringContaining('Nacht Ende') }),
    );
    expect(publishDataChangedMock).not.toHaveBeenCalled();
  });

  it('zeigt Fehler-Snackbar wenn Sonderschicht Ende vor Sonderschicht Beginn liegt', async () => {
    const modal = createFullModal({ nacht: false });
    const sonderCb = document.createElement('input') as HTMLInputElement;
    sonderCb.id = 'sonder';
    sonderCb.type = 'checkbox';
    sonderCb.checked = true;
    modal.appendChild(sonderCb);
    const sonderVon = document.createElement('input') as HTMLInputElement;
    sonderVon.id = 'sonderVon';
    sonderVon.value = '2023-04-10';
    modal.appendChild(sonderVon);
    const sonderBis = document.createElement('input') as HTMLInputElement;
    sonderBis.id = 'sonderBis';
    sonderBis.value = '2023-04-08';
    modal.appendChild(sonderBis);
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 4);
    Storage.set('Jahr', 2023);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(createSnackBarMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error', message: expect.stringContaining('Sonderschicht') }),
    );
    expect(publishDataChangedMock).not.toHaveBeenCalled();
  });

  it('zeigt Warn-Snackbar wenn Bereitschaftszeitraum bereits vorhanden (calculateBZ gibt false zurück)', async () => {
    const modal = createFullModal();
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 4);
    Storage.set('Jahr', 2023);
    calculateBereitschaftsZeitenMock.mockReturnValue(false);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(createSnackBarMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'warning' }));
    expect(publishDataChangedMock).not.toHaveBeenCalled();
  });

  it('fügt Bereitschaftszeitraum hinzu und aktualisiert Tabelle bei Erfolg (gleicher Monat)', async () => {
    const modal = createFullModal();
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 4);
    Storage.set('Jahr', 2023);

    const newRow = createBZ('2023-04-05T15:45', '2023-04-12T07:00');
    calculateBereitschaftsZeitenMock.mockReturnValue([newRow]);
    Storage.set('dataBZ', []);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(calculateBereitschaftsZeitenMock).toHaveBeenCalledTimes(1);
    expect(tableBZ.instance.rows.load).toHaveBeenCalled();
    expect(tableBZ.instance.rows.setFilter).toHaveBeenCalled();
    expect(tableBZ.instance.drawRows).toHaveBeenCalled();
    expect(publishDataChangedMock).toHaveBeenCalledTimes(1);
    expect(createSnackBarMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));
  });

  it('berechnet beide Monatshälften bei Monatsgrenze (gleicher Jahrgang)', async () => {
    // Bereitschaft starts in April, ends in May
    const modal = createFullModal({
      bA: '2023-04-28',
      bAT: '15:45',
      bE: '2023-05-05',
      bET: '07:00',
      nacht: false,
    });
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 4);
    Storage.set('Jahr', 2023);

    const aprilRow = createBZ('2023-04-28T15:45', '2023-05-01T00:00', 'april');
    const mayRow = createBZ('2023-05-01T00:00', '2023-05-05T07:00', 'may');
    // first call → April half, second call → May half
    calculateBereitschaftsZeitenMock.mockReturnValueOnce([aprilRow]).mockReturnValueOnce([mayRow]);
    Storage.set('dataBZ', []);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(calculateBereitschaftsZeitenMock).toHaveBeenCalledTimes(2);
    expect(publishDataChangedMock).toHaveBeenCalledTimes(1);
  });

  it('zeigt Offline-Snackbar bei Jahreswechsel ohne Internetverbindung', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    const modal = createFullModal({
      bA: '2023-12-28',
      bAT: '15:45',
      bE: '2024-01-05',
      bET: '07:00',
      nacht: false,
    });
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 12);
    Storage.set('Jahr', 2023);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(createSnackBarMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error', message: expect.stringContaining('Offline') }),
    );
    expect(apiLoadYearMock).not.toHaveBeenCalled();
    expect(publishDataChangedMock).not.toHaveBeenCalled();

    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('speichert ohne Jahreswechsel wenn die Offline-Snackbar-Aktion "ohne wechsel fortsetzen" gewählt wird', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    const modal = createFullModal({
      bA: '2023-12-28',
      bAT: '15:45',
      bE: '2024-01-05',
      bET: '07:00',
      nacht: false,
    });
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 12);
    Storage.set('Jahr', 2023);
    Storage.set('dataBZ', []);

    const continuedRow = createBZ('2023-12-28T15:45', '2023-12-31T23:59', 'dez-only');
    calculateBereitschaftsZeitenMock.mockReturnValue([continuedRow]);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    const call = createSnackBarMock.mock.calls.find(c => (c[0] as { message: string }).message.includes('Offline'));
    const action = (call?.[0] as { actions: { text: string; function: () => void }[] }).actions.find(a =>
      a.text.includes('fortsetzten'),
    );
    expect(action).toBeDefined();

    createSnackBarMock.mockClear();
    action!.function();

    expect(calculateBereitschaftsZeitenMock).toHaveBeenCalledTimes(1);
    expect(tableBZ.instance.rows.load).toHaveBeenCalled();
    const storedBzs = Storage.get<IDatenBZ[]>('dataBZ', { default: [] });
    expect(storedBzs).toContainEqual(continuedRow);
    expect(clearLoadingMock).toHaveBeenCalledWith('btnESZ');
    expect(createSnackBarMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));

    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('zeigt Warnung wenn "ohne wechsel fortsetzen" Zeitraum bereits vorhanden ist', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    const modal = createFullModal({
      bA: '2023-12-28',
      bAT: '15:45',
      bE: '2024-01-05',
      bET: '07:00',
      nacht: false,
    });
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 12);
    Storage.set('Jahr', 2023);
    Storage.set('dataBZ', []);

    calculateBereitschaftsZeitenMock.mockReturnValue(false);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    const call = createSnackBarMock.mock.calls.find(c => (c[0] as { message: string }).message.includes('Offline'));
    const action = (call?.[0] as { actions: { text: string; function: () => void }[] }).actions.find(a =>
      a.text.includes('fortsetzten'),
    );

    createSnackBarMock.mockClear();
    action!.function();

    expect(createSnackBarMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'warning', message: expect.stringContaining('Bereits vorhanden') }),
    );
    expect(clearLoadingMock).toHaveBeenCalledWith('btnESZ');

    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('bricht ohne Speichern ab wenn die Offline-Snackbar-Aktion "Abbrechen" gewählt wird', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    const modal = createFullModal({
      bA: '2023-12-28',
      bAT: '15:45',
      bE: '2024-01-05',
      bET: '07:00',
      nacht: false,
    });
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 12);
    Storage.set('Jahr', 2023);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    const call = createSnackBarMock.mock.calls.find(c => (c[0] as { message: string }).message.includes('Offline'));
    const action = (call?.[0] as { actions: { text: string; function: () => void }[] }).actions.find(
      a => a.text === 'Abbrechen',
    );
    expect(action).toBeDefined();

    clearLoadingMock.mockClear();
    action!.function();

    expect(clearLoadingMock).toHaveBeenCalledWith('btnESZ');
    expect(publishDataChangedMock).not.toHaveBeenCalled();

    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('bricht Jahreswechsel-API-Aufruf bei Fehler still ab (catch)', async () => {
    const modal = createFullModal({
      bA: '2023-12-28',
      bAT: '15:45',
      bE: '2024-01-05',
      bET: '07:00',
      nacht: false,
    });
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 12);
    Storage.set('Jahr', 2023);
    Storage.set('dataBZ', []);

    apiLoadYearMock.mockRejectedValue(new Error('Netzwerkfehler'));
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(publishDataChangedMock).not.toHaveBeenCalled();
    expect(apiBulkMock).not.toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });

  it('ruft API für Jahreswechsel auf und speichert Daten für beide Jahre bei Erfolg', async () => {
    const modal = createFullModal({
      bA: '2023-12-28',
      bAT: '15:45',
      bE: '2024-01-05',
      bET: '07:00',
      nacht: false,
    });
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 12);
    Storage.set('Jahr', 2023);
    Storage.set('dataBZ', []);

    const janRow = createBZ('2024-01-01T00:00', '2024-01-05T07:00', 'jan');
    const dezRow = createBZ('2023-12-28T15:45', '2024-01-01T00:00', 'dez');

    apiLoadYearMock.mockResolvedValue({ data: [] });
    apiBulkMock.mockResolvedValue({ errors: [], created: [janRow], updated: [], deleted: [] });
    // first call: folgeMonatData (January), second call: monatData (December)
    calculateBereitschaftsZeitenMock.mockReturnValueOnce([janRow]).mockReturnValueOnce([dezRow]);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(apiLoadYearMock).toHaveBeenCalledWith(2024);
    expect(apiBulkMock).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.any(Array) }),
      expect.any(Number),
      2024,
    );
    expect(createSnackBarMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));
    expect(publishDataChangedMock).toHaveBeenCalledTimes(1);
  });

  it('zeigt Fehler-Snackbar wenn Jahreswechsel-Bulk Fehler zurückgibt', async () => {
    const modal = createFullModal({
      bA: '2023-12-28',
      bAT: '15:45',
      bE: '2024-01-05',
      bET: '07:00',
      nacht: false,
    });
    const tableBZ = createTableBZMock();
    Storage.set('Monat', 12);
    Storage.set('Jahr', 2023);
    Storage.set('dataBZ', []);

    const janRow = createBZ('2024-01-01T00:00', '2024-01-05T07:00', 'jan');
    apiLoadYearMock.mockResolvedValue({ data: [] });
    apiBulkMock.mockResolvedValue({ errors: [{ message: 'conflict' }], created: [], updated: [], deleted: [] });
    calculateBereitschaftsZeitenMock.mockReturnValueOnce([janRow]);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(createSnackBarMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
    expect(publishDataChangedMock).not.toHaveBeenCalled();
  });

  // ─── Overrides nur aus Variante + Arbeitszeiten-Editor (read-only Zeitfelder erzeugen keine) ───

  function setupNachtStorage(): void {
    Storage.set('Monat', 4);
    Storage.set('Jahr', 2023);
    Storage.set('dataBZ', []);
    Storage.set('VorgabenU', {
      Arbeitszeit: {
        frueh: { default: { beginn: '07:00', ende: '15:45', pause: 30 } },
        nacht: { default: { beginn: '19:45', ende: '06:15', pause: 45 }, regelarbeitstage: [7, 1, 2, 3] },
        fahrzeit: '',
      },
      Pers: { Bundesland: 'HE' },
    } as never);
  }

  it('reicht den Editor-Override an die Berechnung durch', async () => {
    setupNachtStorage();
    setBereitschaftRuntimeOverrides({ nacht: { default: { beginn: '19:45', ende: '05:00', pause: 45 } } });
    const modal = createFullModal({
      bA: '2023-04-06',
      bAT: '15:45',
      bE: '2023-04-13',
      bET: '07:00',
      nacht: true,
      nA: '2023-04-09',
      nAT: '19:45',
      nE: '2023-04-13',
      nET: '06:15',
    });
    const tableBZ = createTableBZMock();
    calculateBereitschaftsZeitenMock.mockReturnValue([createBZ('2023-04-06T13:45', '2023-04-13T05:00')]);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    const overrides = calculateBereitschaftsZeitenMock.mock.calls[0]?.[9] as
      { nacht?: { default?: { ende: string } } } | undefined;
    expect(overrides?.nacht?.default?.ende).toBe('05:00');
  });

  it('erzeugt KEINEN Override aus den (read-only) Zeitfeldern, auch wenn sie abweichen', async () => {
    setupNachtStorage();
    const modal = createFullModal({
      bA: '2023-04-06',
      bAT: '15:45',
      bE: '2023-04-13',
      bET: '07:00',
      nacht: true,
      nA: '2023-04-09',
      nAT: '20:00', // weicht ab – wird aber nicht mehr als Override erfasst
      nE: '2023-04-13',
      nET: '05:00',
    });
    const tableBZ = createTableBZMock();
    calculateBereitschaftsZeitenMock.mockReturnValue([createBZ('2023-04-06T13:45', '2023-04-13T05:00')]);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    const overrides = calculateBereitschaftsZeitenMock.mock.calls[0]?.[7] as { nacht?: unknown } | undefined;
    expect(overrides?.nacht).toBeUndefined();
  });

  // ─── Jahreswechsel: Doppelanlage und Abbrueche ───────────────────────────────

  function setupDezember(): { modal: HTMLDivElement; tableBZ: ReturnType<typeof createTableBZMock> } {
    Storage.set('Monat', 12);
    Storage.set('Jahr', 2026);
    Storage.set('dataBZ', []);
    return {
      modal: createFullModal({ bA: '2026-12-31', bAT: '15:45', bE: '2027-01-07', bET: '07:00' }),
      tableBZ: createTableBZMock(),
    };
  }

  it('behandelt ein Ende genau am 01.01. 00:00 als einen Monat', async () => {
    Storage.set('Monat', 12);
    Storage.set('Jahr', 2026);
    Storage.set('dataBZ', []);
    const modal = createFullModal({ bA: '2026-12-31', bAT: '15:45', bE: '2027-01-01', bET: '00:00' });
    calculateBereitschaftsZeitenMock.mockReturnValue([createBZ('2026-12-31T15:45', '2027-01-01T00:00', 'dez')]);

    await submitBereitschaftsZeiten(modal as never, createTableBZMock() as never);

    expect(calculateBereitschaftsZeitenMock).toHaveBeenCalledTimes(1);
    expect(apiLoadYearMock).not.toHaveBeenCalled();
    expect(apiBulkMock).not.toHaveBeenCalled();
    expect(publishDataChangedMock).toHaveBeenCalledTimes(1);
  });

  it('sendet beim Jahreswechsel nur neue Zeilen als create und geaenderte als update', async () => {
    const { modal, tableBZ } = setupDezember();
    const unveraendert = createBZ('2027-01-09T08:00', '2027-01-10T08:00', 'alt');
    const verlaengert = createBZ('2027-01-01T08:00', '2027-01-02T08:00', 'geaendert');
    const neu = { Beginn: '2027-01-02T08:00', Ende: '2027-01-03T08:00', Pause: 0 };
    apiLoadYearMock.mockResolvedValue({ data: [unveraendert, verlaengert] });
    apiBulkMock.mockResolvedValue({ errors: [] });
    calculateBereitschaftsZeitenMock
      .mockImplementationOnce(() => {
        // wie `vorhandenCheck`: vorhandene Zeile wird direkt angepasst
        verlaengert.Ende = '2027-01-02T12:00';
        return [verlaengert, neu, unveraendert];
      })
      .mockReturnValueOnce([createBZ('2026-12-31T15:45', '2027-01-01T00:00', 'dez')]);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    const items = apiBulkMock.mock.calls[0][0] as { create: IDatenBZ[]; update: IDatenBZ[] };
    expect(items.create.map(row => row.Beginn)).toEqual(['2027-01-02T08:00']);
    expect(items.update.map(row => row._id)).toEqual(['geaendert']);
  });

  it('legt den Dezember an, wenn der Januar schon vollstaendig vorhanden ist', async () => {
    const { modal, tableBZ } = setupDezember();
    apiLoadYearMock.mockResolvedValue({ data: [createBZ('2027-01-01T00:00', '2027-01-07T07:00', 'jan')] });
    calculateBereitschaftsZeitenMock
      .mockReturnValueOnce(false)
      .mockReturnValueOnce([createBZ('2026-12-31T15:45', '2027-01-01T00:00', 'dez')]);

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(apiBulkMock).not.toHaveBeenCalled();
    expect(publishDataChangedMock).toHaveBeenCalledTimes(1);
    expect(clearLoadingMock).toHaveBeenCalled();
  });

  it('beendet den Ladezustand und meldet den Fehler, wenn der Jahreswechsel scheitert', async () => {
    const { modal, tableBZ } = setupDezember();
    apiLoadYearMock.mockRejectedValue(new Error('offline'));

    await submitBereitschaftsZeiten(modal as never, tableBZ as never);

    expect(clearLoadingMock).toHaveBeenCalled();
    expect(createSnackBarMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
  });
});
