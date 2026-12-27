import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test';
import { registerHook } from '@/shared/lib/feature';

const { mockSetActAsUser, mockLoadUserDaten, mockGetStoredMonatJahr, mockConfirm, mockVerwerfeKonflikt } = (
  vi as typeof vi & { hoisted: <T>(factory: () => T) => T }
).hoisted(() => ({
  mockSetActAsUser: vi.fn(),
  mockLoadUserDaten: vi.fn(),
  mockGetStoredMonatJahr: vi.fn(() => ({ monat: 3, jahr: 2026 })),
  mockConfirm: vi.fn(),
  mockVerwerfeKonflikt: vi.fn(),
}));

vi.mock('@/shared/ui/dialog/confirmDialog', () => ({ confirmDialog: mockConfirm }));
vi.mock('@/pages/admin/api/api', () => ({
  setActAsUser: mockSetActAsUser,
}));
registerHook('session:load-month', mockLoadUserDaten);
registerHook('session:discard-conflict', mockVerwerfeKonflikt);
vi.mock('@/shared/lib/date/dateStorage', () => ({
  getStoredMonatJahr: mockGetStoredMonatJahr,
}));

import '@/app/features';
import Storage from '@/shared/lib/storage/Storage';
import {
  clearLoadedUserResourceCache,
  loadUserDataForAdminSelection,
  loadOwnUserData,
} from '@/pages/admin/model/actAs';

describe('actAs utilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockLoadUserDaten.mockResolvedValue(undefined);
    // hash-Setter tolerant machen
    Object.defineProperty(window, 'location', {
      value: { hash: '' },
      writable: true,
      configurable: true,
    });
  });

  describe('clearLoadedUserResourceCache', () => {
    it('entfernt alle Ressourcen-Keys aus dem Storage', () => {
      Storage.set('VorgabenU', { Pers: {} });
      Storage.set('dataBZ', []);
      Storage.set('dataBE', []);
      Storage.set('dataE', []);
      Storage.set('dataN', []);
      Storage.set('dataEA', []);
      Storage.set('datenBerechnung', {});
      Storage.set('VorgabenUOffen', 1);
      Storage.set('dataServer', {});
      Storage.set('Jahreswechsel', true);

      clearLoadedUserResourceCache();

      expect(Storage.get('Jahreswechsel')).toBeNull();

      expect(Storage.get('VorgabenU')).toBeNull();
      expect(Storage.get('VorgabenUOffen')).toBeNull();
      expect(Storage.get('dataBZ')).toBeNull();
      expect(Storage.get('dataBE')).toBeNull();
      expect(Storage.get('dataE')).toBeNull();
      expect(Storage.get('dataN')).toBeNull();
      expect(Storage.get('dataEA')).toBeNull();
      expect(Storage.get('datenBerechnung')).toBeNull();
      expect(Storage.get('dataServer')).toBeNull();
    });

    it('bricht nicht ab wenn Keys bereits fehlen', () => {
      expect(() => clearLoadedUserResourceCache()).not.toThrow();
    });
  });

  describe('loadUserDataForAdminSelection', () => {
    it('ruft setActAsUser, clearCache und loadUserDaten auf', async () => {
      await loadUserDataForAdminSelection('user-123', 'Max Mustermann');

      expect(mockSetActAsUser).toHaveBeenCalledWith('user-123', 'Max Mustermann');
      expect(mockVerwerfeKonflikt).toHaveBeenCalledTimes(1);
      expect(mockLoadUserDaten).toHaveBeenCalledWith(3, 2026);
    });

    it('setzt window.location.hash auf #start', async () => {
      await loadUserDataForAdminSelection('user-456');

      expect(window.location.hash).toBe('#start');
    });

    it('löscht nach dem Aufruf die gecachten Nutzerdaten', async () => {
      Storage.set('dataBZ', [{ some: 'data' }]);

      await loadUserDataForAdminSelection('user-789');

      expect(Storage.get('dataBZ')).toBeNull();
    });
  });

  describe('mit offenen Aenderungen', () => {
    /** Tabelle mit einer ungespeicherten Zeile; `load` merkt, was die Tabelle danach enthaelt. */
    function offeneTabelle() {
      const load = vi.fn();
      const table = document.createElement('table') as HTMLTableElement & { instance: unknown };
      table.id = 'tableBZ';
      table.instance = { rows: { getChanges: () => ({ create: [{}], update: [], delete: [] }), load } };
      document.body.appendChild(table);
      return { load, table };
    }

    beforeEach(() => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
      Storage.set('Benutzer', 'Admin');
    });

    afterEach(() => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      document.body.innerHTML = '';
    });

    it('wechselt bei Abbruch nicht und laesst alles stehen', async () => {
      const { load } = offeneTabelle();
      Storage.set('dataBZ', [{ some: 'data' }]);
      mockConfirm.mockResolvedValue(false);

      await loadUserDataForAdminSelection('user-123');

      expect(mockConfirm).toHaveBeenCalledTimes(1);
      expect(mockSetActAsUser).not.toHaveBeenCalled();
      expect(mockLoadUserDaten).not.toHaveBeenCalled();
      expect(load).not.toHaveBeenCalled();
      expect(Storage.get('dataBZ')).not.toBeNull();
    });

    it('verwirft bei Bestaetigung die Zeilen des bisherigen Benutzers vor dem Wechsel', async () => {
      const { load } = offeneTabelle();
      mockConfirm.mockResolvedValue(true);
      load.mockImplementation(() => expect(mockSetActAsUser).not.toHaveBeenCalled());

      await loadUserDataForAdminSelection('user-123');

      expect(load).toHaveBeenCalledWith([]);
      expect(mockSetActAsUser).toHaveBeenCalledWith('user-123', undefined);
    });
  });

  describe('loadOwnUserData', () => {
    it('ruft loadUserDataForAdminSelection mit null auf', async () => {
      await loadOwnUserData();

      expect(mockSetActAsUser).toHaveBeenCalledWith(null, undefined);
      expect(mockLoadUserDaten).toHaveBeenCalledWith(3, 2026);
    });
  });
});
