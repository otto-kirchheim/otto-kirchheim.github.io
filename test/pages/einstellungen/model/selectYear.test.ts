import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test';
import { registerHook } from '@/shared/lib/feature';

const { createSnackBarMock, setLoadingMock, loadUserDatenMock, setMonatJahrMock, buttonDisableMock } = vi.hoisted(
  () => ({
    buttonDisableMock: vi.fn(),
    createSnackBarMock: vi.fn(),
    setLoadingMock: vi.fn(),
    loadUserDatenMock: vi.fn(),
    setMonatJahrMock: vi.fn(),
  }),
);

vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({
  createSnackBar: createSnackBarMock,
}));

vi.mock('@/shared/ui/button-loading/setLoading', () => ({
  default: setLoadingMock,
}));

vi.mock('@/shared/ui/button-loading/buttonDisable', () => ({ default: buttonDisableMock }));

registerHook('session:load-month', loadUserDatenMock);

vi.mock('@/shared/model/period/setMonatJahr', () => ({
  default: setMonatJahrMock,
}));

import Storage from '@/shared/lib/storage/Storage';
import selectYear from '@/pages/einstellungen/model/selectYear';
import changeMonatJahr from '@/shared/model/period/changeMonatJahr';
import '@/app/features';
import { gleicheAb, merkeLadenOffen } from '@/shared/lib/autosave/abgleich';

describe('SelectYear', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });

    container = document.createElement('div');
    container.innerHTML = `
      <input id="Monat" value="3" />
      <input id="Jahr" value="2026" />
    `;
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    localStorage.clear();
    Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  });

  it('wechselt waehrend eines laufenden Abgleichs erst danach', async () => {
    let fertig: (wert: boolean) => void = () => {};
    loadUserDatenMock.mockImplementationOnce(
      () =>
        new Promise<boolean>(resolve => {
          fertig = resolve;
        }),
    );
    merkeLadenOffen();
    const abgleich = gleicheAb(
      () => false,
      () => {},
    );
    loadUserDatenMock.mockClear();

    selectYear(5, 2026);
    expect(Storage.check('Monat')).toBe(false);

    fertig(true);
    await abgleich;
    await Promise.resolve();

    expect(Storage.get<number>('Monat', true)).toBe(5);
  });

  it('bricht offline ohne eigenen Snackbar ab (globale Offline-Banner reicht, siehe setOffline.ts)', () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    try {
      selectYear();
      expect(createSnackBarMock).not.toHaveBeenCalled();
      expect(setLoadingMock).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    }
  });

  it('liest Monat/Jahr aus DOM-Inputs und speichert sie', () => {
    selectYear();
    expect(Storage.get<number>('Jahr')).toBe(2026);
    expect(Storage.get<number>('Monat')).toBe(3);
    expect(setMonatJahrMock).toHaveBeenCalledWith(2026, 3);
    expect(setLoadingMock).toHaveBeenCalledWith('btnAuswaehlen');
  });

  it('verwendet übergebene Monat/Jahr statt DOM', () => {
    selectYear(5, 2025);
    expect(Storage.get<number>('Jahr')).toBe(2025);
    expect(Storage.get<number>('Monat')).toBe(5);
    expect(setMonatJahrMock).toHaveBeenCalledWith(2025, 5);
  });

  it('setzt Jahreswechsel-Flag bei Jahresänderung', () => {
    Storage.set('Jahr', 2025);
    Storage.set('Monat', 12);
    selectYear(1, 2026);
    expect(Storage.get<boolean>('Jahreswechsel')).toBe(true);
  });

  it('setzt kein Jahreswechsel-Flag wenn Jahr gleich bleibt', () => {
    Storage.set('Jahr', 2026);
    Storage.set('Monat', 2);
    selectYear(3, 2026);
    expect(Storage.get('Jahreswechsel')).toBeNull();
  });

  it.each([
    { richtung: 'vorwaerts auf Januar', vorher: 2025, monat: 1 },
    { richtung: 'rueckwaerts auf Dezember', vorher: 2027, monat: 12 },
    { richtung: 'mehrere Jahre vorwaerts auf Januar', vorher: 2023, monat: 1 },
  ])('springt beim Jahreswechsel im Formular $richtung', ({ vorher, monat }) => {
    Storage.set('Jahr', vorher);
    Storage.set('Monat', 6);
    selectYear();
    expect(Storage.get<number>('Monat')).toBe(monat);
    expect(setMonatJahrMock).toHaveBeenCalledWith(2026, monat);
  });

  it('behaelt den gewaehlten Monat, wenn das Jahr gleich bleibt', () => {
    Storage.set('Jahr', 2026);
    Storage.set('Monat', 6);
    selectYear();
    expect(Storage.get<number>('Monat')).toBe(3);
  });

  it('laesst einen vorgegebenen Monat auch beim Jahreswechsel stehen (Login, Session)', () => {
    Storage.set('Jahr', 2025);
    Storage.set('Monat', 12);
    selectYear(6, 2026);
    expect(Storage.get<number>('Monat')).toBe(6);
  });

  it('ruft loadUserDaten auf wenn Benutzer eingeloggt ist', () => {
    Storage.set('Benutzer', 'Max');
    Storage.set('BenutzerRolle', 'member');
    Storage.set('AccessToken', 'access-token');
    selectYear(3, 2026);
    expect(loadUserDatenMock).toHaveBeenCalledWith(3, 2026);
  });

  it('ruft loadUserDaten nicht auf wenn kein Benutzer', () => {
    selectYear(3, 2026);
    expect(loadUserDatenMock).not.toHaveBeenCalled();
  });

  describe('Jahr laden scheitert', () => {
    const warte = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

    beforeEach(() => {
      Storage.set('Benutzer', 'Max');
      Storage.set('BenutzerRolle', 'member');
      Storage.set('AccessToken', 'access-token');
      Storage.set('Jahr', 2026);
      Storage.set('Monat', 12);
    });

    it('bleibt beim geladenen Jahr und entfernt den Jahreswechsel-Merker', async () => {
      loadUserDatenMock.mockResolvedValue(false);

      selectYear(1, 2027);
      await warte();

      expect(Storage.get<number>('Jahr')).toBe(2026);
      expect(Storage.get<number>('Monat')).toBe(12);
      expect(Storage.get('Jahreswechsel')).toBeNull();
      expect(setMonatJahrMock).toHaveBeenLastCalledWith(2026, 12);
      expect(document.querySelector<HTMLInputElement>('#Jahr')?.value).toBe('2026');
      expect(createSnackBarMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'warning' }));
    });

    it('setzt die Tabellenfilter auf den alten Monat zurueck, auch nach einem Monatswechsel waehrend des Ladens', async () => {
      const setFilter = vi.fn();
      const tabelle = document.createElement('table');
      tabelle.id = 'tableE';
      (tabelle as unknown as { instance: unknown }).instance = { rows: { setFilter } };
      container.appendChild(tabelle);
      let fertig: (ok: boolean) => void = () => {};
      loadUserDatenMock.mockReturnValue(new Promise<boolean>(resolve => (fertig = resolve)));

      // wie im Formular: das Feld steht schon auf dem neuen Jahr
      container.querySelector<HTMLInputElement>('#Jahr')!.value = '2027';
      selectYear(1, 2027);
      const monat = container.querySelector<HTMLInputElement>('#Monat')!;
      monat.value = '5';
      changeMonatJahr();
      // das neue Jahr laedt noch: die Knoepfe bleiben gesperrt
      expect(buttonDisableMock).toHaveBeenLastCalledWith(true);

      fertig(false);
      await warte();

      const zeigt = setFilter.mock.lastCall?.[0] as (zeile: unknown) => boolean;
      expect(zeigt({ Tag: '2026-12-30', Buchungstag: '2026-12-30' })).toBe(true);
    });

    it('laesst das neue Jahr stehen, wenn das Laden klappt', async () => {
      loadUserDatenMock.mockResolvedValue(true);

      selectYear(1, 2027);
      await warte();

      expect(Storage.get<number>('Jahr')).toBe(2027);
      expect(createSnackBarMock).not.toHaveBeenCalled();
    });

    it('befuellt nach einer Abmeldung waehrend des Ladens nichts neu', async () => {
      loadUserDatenMock.mockImplementation(async () => {
        localStorage.clear();
        return false;
      });

      selectYear(1, 2027);
      await warte();

      expect(Storage.get('Jahr')).toBeNull();
      expect(createSnackBarMock).not.toHaveBeenCalled();
    });
  });

  it('wirft Fehler wenn Monats-Input fehlt (ohne Parameter)', () => {
    container.remove();
    expect(() => selectYear()).toThrow('Monats Input nicht gefunden');
  });
});
