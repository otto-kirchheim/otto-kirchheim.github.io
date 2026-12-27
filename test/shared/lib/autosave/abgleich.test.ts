import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test';

import { gleicheAb, ladenErledigt, merkeAbgleichOffen, merkeLadenOffen } from '@/shared/lib/autosave/abgleich';
import { setKonfliktOffen } from '@/shared/lib/autosave/konfliktStatus';
import { clearAllHooks, registerHook } from '@/shared/lib/feature';
import Storage from '@/shared/lib/storage/Storage';

const sichere = vi.fn();

/** Registriert den Lade-Hook mit festem Ergebnis. */
function ladeHook(ergebnis = true) {
  const laden = vi.fn(async () => ergebnis);
  registerHook('session:load-month', laden);
  return laden;
}

describe('gleicheAb', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAllHooks();
    localStorage.clear();
    Storage.set('Monat', 3);
    Storage.set('Jahr', 2026);
    ladenErledigt();
    setKonfliktOffen(false);
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('laedt ohne Offline-Phase nicht', async () => {
    const laden = ladeHook();

    expect(await gleicheAb(() => true, sichere)).toBe(true);
    expect(laden).not.toHaveBeenCalled();
  });

  it('laedt nach einer Offline-Phase nur mit offenen Aenderungen', async () => {
    const laden = ladeHook();

    merkeAbgleichOffen();
    expect(await gleicheAb(() => false, sichere)).toBe(true);
    expect(laden).not.toHaveBeenCalled();

    merkeAbgleichOffen();
    expect(await gleicheAb(() => true, sichere)).toBe(true);
    expect(laden).toHaveBeenCalledWith(3, 2026);
    expect(sichere).toHaveBeenCalledTimes(1);
  });

  it('laedt nach einem Offline-Start auch ohne offene Aenderungen, bei mehreren Aufrufern nur einmal', async () => {
    const laden = ladeHook();
    merkeLadenOffen();

    const ergebnisse = await Promise.all([gleicheAb(() => false, sichere), gleicheAb(() => false, sichere)]);

    expect(ergebnisse).toEqual([true, true]);
    expect(laden).toHaveBeenCalledTimes(1);
  });

  it('zaehlt ein Laden nicht, waehrend dessen der Benutzer gewechselt wurde', async () => {
    const laden = vi.fn(async () => {
      Storage.set('actAsUserId', 'anderer');
      return true;
    });
    registerHook('session:load-month', laden);
    merkeLadenOffen();

    expect(await gleicheAb(() => true, sichere)).toBe(false);
    expect(await gleicheAb(() => true, sichere)).toBe(true);
    expect(laden).toHaveBeenCalledTimes(2);
  });

  it('versucht es nach einem Ladefehler erneut', async () => {
    const laden = ladeHook(false);
    merkeLadenOffen();

    expect(await gleicheAb(() => true, sichere)).toBe(false);
    expect(await gleicheAb(() => true, sichere)).toBe(false);
    expect(laden).toHaveBeenCalledTimes(2);
  });

  it('gibt bei offenem Konflikt und offline nichts frei', async () => {
    ladeHook();
    merkeAbgleichOffen();
    setKonfliktOffen(true);
    expect(await gleicheAb(() => true, sichere)).toBe(false);
    setKonfliktOffen(false);

    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    expect(await gleicheAb(() => true, sichere)).toBe(false);
  });
});
