import { beforeEach, describe, expect, it, vi } from 'bun:test';

const mocks = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  flushAll: vi.fn(),
  flushResource: vi.fn(),
  status: vi.fn(),
  autoSaveAn: vi.fn(),
  onStatus: vi.fn(),
  confirm: vi.fn(),
  veraltet: vi.fn(),
  synchronisiere: vi.fn(),
}));

vi.mock('@/shared/lib/autosave/autoSave', () => ({
  flushAll: mocks.flushAll,
  flushResource: mocks.flushResource,
  getResourceStatus: mocks.status,
  isAutoSaveEnabled: mocks.autoSaveAn,
  onAutoSaveStatus: mocks.onStatus,
  synchronisiereNachVerbinden: mocks.synchronisiere,
}));
vi.mock('@/shared/ui/dialog/confirmDialog', () => ({ confirmDialog: mocks.confirm }));
vi.mock('@/shared/api/FetchRetry', () => ({ istVersionVeraltet: mocks.veraltet }));

import '@/app/features';
import { setKonfliktOffen } from '@/shared/lib/autosave/konfliktStatus';
import { hatUngespeichertes, sichereVorVerlassen } from '@/shared/lib/autosave/sichereVorVerlassen';
import Storage from '@/shared/lib/storage/Storage';

interface Offen {
  create: unknown[];
  update: unknown[];
  delete: string[];
}

/** Tabelle mit ungespeicherten Änderungen; `leere()` spielt das erfolgreiche Speichern. */
function tabelle(id: string, offen: Partial<Offen>) {
  const stand: Offen = { create: [], update: [], delete: [], ...offen };
  const el = document.createElement('table') as HTMLTableElement & { instance: unknown };
  el.id = id;
  el.instance = { rows: { getChanges: () => stand } };
  document.body.appendChild(el);
  return {
    stand,
    leere: () => {
      stand.create = [];
      stand.update = [];
      stand.delete = [];
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  document.body.innerHTML = '';
  setKonfliktOffen(false);
  Storage.set('Benutzer', 'Max');
  mocks.status.mockReturnValue({ status: 'idle' });
  mocks.autoSaveAn.mockReturnValue(true);
  mocks.synchronisiere.mockResolvedValue(true);
  mocks.flushAll.mockResolvedValue(undefined);
  mocks.flushResource.mockResolvedValue(undefined);
  mocks.confirm.mockResolvedValue(true);
  mocks.veraltet.mockReturnValue(false);
});

describe('hatUngespeichertes', () => {
  it('ist ohne Änderungen falsch', () => {
    tabelle('tableE', {});
    expect(hatUngespeichertes('abmelden')).toBe(false);
  });

  it('sieht Änderungen in Tabellen und ohne Tabelle im Storage', () => {
    Storage.set('dataN', [{ Tag: '01.12.2026', __localState: 'modified' }]);
    expect(hatUngespeichertes('abmelden')).toBe(true);
    localStorage.clear();

    tabelle('tableE', { create: [{}] });
    expect(hatUngespeichertes('abmelden')).toBe(true);
  });
});

describe('offline gespeicherte Einstellungen', () => {
  beforeEach(() => void Storage.set('VorgabenUOffen', 1));

  it('zaehlen beim Abmelden als ungespeichert, beim Jahreswechsel nicht', () => {
    expect(hatUngespeichertes('abmelden')).toBe(true);
    expect(hatUngespeichertes('wechseln')).toBe(false);
  });

  it('werden vor dem Abmelden gesendet', async () => {
    mocks.flushResource.mockImplementation(async () => void Storage.remove('VorgabenUOffen'));

    expect(await sichereVorVerlassen('abmelden')).toBe(true);
    expect(mocks.flushResource).toHaveBeenCalledWith('settings');
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it('werden offline nicht gesendet und in der Rueckfrage genannt', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    mocks.confirm.mockResolvedValue(false);
    try {
      expect(await sichereVorVerlassen('abmelden')).toBe(false);
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    }

    expect(mocks.flushResource).not.toHaveBeenCalled();
    expect(mocks.confirm).toHaveBeenCalledWith(expect.stringContaining('Einstellungen'), expect.anything());
    expect(mocks.confirm).toHaveBeenCalledWith(expect.stringContaining('offline'), expect.anything());
  });

  it('werden ohne gelungenen Abgleich nicht gesendet', async () => {
    mocks.synchronisiere.mockResolvedValue(false);
    mocks.confirm.mockResolvedValue(false);

    expect(await sichereVorVerlassen('abmelden')).toBe(false);
    expect(mocks.flushResource).not.toHaveBeenCalled();
  });
});

describe('sichereVorVerlassen', () => {
  it('sendet neue und geänderte Zeilen ohne Rückfrage', async () => {
    const ewt = tabelle('tableE', { create: [{}], update: [{}] });
    mocks.flushAll.mockImplementation(async () => ewt.leere());

    expect(await sichereVorVerlassen('wechseln')).toBe(true);
    expect(mocks.flushAll).toHaveBeenCalledTimes(1);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it('fragt vor dem Ausführen vorgemerkter Löschungen und sendet bei Abbruch nichts', async () => {
    tabelle('tableE', { delete: ['1'] });
    mocks.confirm.mockResolvedValue(false);

    expect(await sichereVorVerlassen('abmelden')).toBe(false);
    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    expect(mocks.flushAll).not.toHaveBeenCalled();
  });

  it('fragt bei abgeschaltetem AutoSave vor dem Senden', async () => {
    const ewt = tabelle('tableE', { create: [{}] });
    mocks.autoSaveAn.mockReturnValue(false);
    mocks.flushAll.mockImplementation(async () => ewt.leere());

    expect(await sichereVorVerlassen('wechseln')).toBe(true);
    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    expect(mocks.flushAll).toHaveBeenCalledTimes(1);
  });

  it('lässt den Benutzer entscheiden, wenn das Speichern scheitert', async () => {
    tabelle('tableE', { create: [{}] });
    mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    expect(await sichereVorVerlassen('wechseln')).toBe(false);
    expect(await sichereVorVerlassen('wechseln')).toBe(true);
    expect(mocks.confirm).toHaveBeenLastCalledWith(
      expect.stringContaining('gehen verloren'),
      expect.objectContaining({ confirmLabel: 'Trotzdem wechseln' }),
    );
    // ohne Fortschritt kein zweiter Lauf
    expect(mocks.flushAll).toHaveBeenCalledTimes(2);
  });

  it('startet nach Fortschritt einen zweiten Lauf', async () => {
    const ber = tabelle('tableE', { create: [{}, {}] });
    mocks.flushAll
      .mockImplementationOnce(async () => (ber.stand.create = [{}]))
      .mockImplementationOnce(async () => ber.leere());

    expect(await sichereVorVerlassen('wechseln')).toBe(true);
    expect(mocks.flushAll).toHaveBeenCalledTimes(2);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it('sendet bei offenem Konflikt nie', async () => {
    tabelle('tableE', { create: [{}] });
    setKonfliktOffen(true);
    mocks.confirm.mockResolvedValue(false);

    expect(await sichereVorVerlassen('wechseln')).toBe(false);
    expect(mocks.flushAll).not.toHaveBeenCalled();
    expect(mocks.flushResource).not.toHaveBeenCalled();
  });

  it('sendet bei veralteter Version nichts und nennt beim Abmelden den Grund', async () => {
    tabelle('tableE', { create: [{}] });
    mocks.veraltet.mockReturnValue(true);
    mocks.confirm.mockResolvedValue(false);

    expect(await sichereVorVerlassen('abmelden')).toBe(false);
    expect(mocks.flushAll).not.toHaveBeenCalled();
    expect(mocks.confirm).toHaveBeenCalledWith(
      expect.stringContaining('Speichern ist nicht mehr möglich'),
      expect.objectContaining({ confirmLabel: 'Trotzdem abmelden' }),
    );
  });

  it('bleibt bei veralteter Version im Jahr, ohne Verwerfen anzubieten', async () => {
    tabelle('tableE', { create: [{}] });
    // erst der Speicherversuch deckt die veraltete Version auf
    mocks.flushAll.mockImplementation(async () => mocks.veraltet.mockReturnValue(true));

    expect(await sichereVorVerlassen('wechseln')).toBe(false);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it('sendet wartende Einstellungen mit', async () => {
    mocks.status.mockImplementation((key: string) => ({ status: key === 'settings' ? 'pending' : 'idle' }));

    expect(await sichereVorVerlassen('abmelden')).toBe(true);
    expect(mocks.flushResource).toHaveBeenCalledWith('settings');
  });

  it('wartet auf einen laufenden Speichervorgang', async () => {
    let status = 'saving';
    let melde: () => void = () => {};
    mocks.status.mockImplementation((key: string) => ({ status: key === 'settings' ? 'idle' : status }));
    mocks.onStatus.mockImplementation((listener: () => void) => {
      melde = listener;
      return () => {};
    });
    let fertig = false;

    const lauf = sichereVorVerlassen('wechseln').then(weiter => ((fertig = true), weiter));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(fertig).toBe(false);

    status = 'saved';
    melde();
    expect(await lauf).toBe(true);
  });

  it('bricht ab, wenn beim Speichern abgemeldet wurde', async () => {
    tabelle('tableE', { create: [{}] });
    mocks.flushAll.mockImplementation(async () => localStorage.clear());

    expect(await sichereVorVerlassen('abmelden')).toBe(false);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});

describe('Benutzerwechsel', () => {
  it('nennt offline auch die nur lokal gespeicherten Einstellungen', async () => {
    Storage.set('VorgabenUOffen', 1);
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    mocks.confirm.mockResolvedValue(false);
    try {
      expect(hatUngespeichertes('benutzerwechsel')).toBe(true);
      expect(await sichereVorVerlassen('benutzerwechsel')).toBe(false);
      expect(mocks.confirm).toHaveBeenCalledWith(
        expect.stringContaining('Einstellungen'),
        expect.objectContaining({ title: 'Benutzer wechseln', confirmLabel: 'Trotzdem wechseln' }),
      );
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    }
  });
});
