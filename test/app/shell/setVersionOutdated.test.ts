import { afterEach, describe, expect, it, spyOn, vi } from 'bun:test';
import setVersionOutdated, { aktualisiereApp } from '@/app/shell/setVersionOutdated';
import { getSnackbarsSnapshot, resetSnackbarStore } from '@/shared/ui/snackbar/snackbarStore';

describe('aktualisiereApp', () => {
  it('laedt auch ohne wartenden Service Worker neu (vorher blieb der Knopf wirkungslos)', async () => {
    const neuLaden = spyOn(location, 'reload').mockImplementation(() => undefined);
    const updateSW = vi.fn(async () => undefined);

    await aktualisiereApp(updateSW);

    expect(updateSW).toHaveBeenCalledWith(true);
    expect(neuLaden).toHaveBeenCalledTimes(1);
    neuLaden.mockRestore();
  });

  it('laedt neu, auch wenn das Service-Worker-Update scheitert', async () => {
    const neuLaden = spyOn(location, 'reload').mockImplementation(() => undefined);

    await aktualisiereApp(async () => {
      throw new Error('kein Worker');
    });

    expect(neuLaden).toHaveBeenCalledTimes(1);
    neuLaden.mockRestore();
  });
});

/** Registrierung mit einem Worker, der gerade installiert wird; `wechsle` meldet den naechsten Zustand. */
function installierenderWorker(): { wechsle: (state: ServiceWorkerState) => void } {
  const worker = Object.assign(new EventTarget(), { state: 'installing' as ServiceWorkerState });
  const registrierung = { installing: worker, waiting: null, update: async () => undefined };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => registrierung },
  });
  return {
    wechsle: state => {
      worker.state = state;
      worker.dispatchEvent(new Event('statechange'));
    },
  };
}

describe('aktualisiereApp mit neuem Service Worker', () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');

  afterEach(() => {
    if (original) Object.defineProperty(navigator, 'serviceWorker', original);
    else delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    vi.useRealTimers();
  });

  it.each(['activated', 'redundant'] as const)('laedt neu, sobald der Worker "%s" meldet', async state => {
    const neuLaden = spyOn(location, 'reload').mockImplementation(() => undefined);
    const worker = installierenderWorker();

    const lauf = aktualisiereApp(async () => undefined);
    await Bun.sleep(10);
    expect(neuLaden).not.toHaveBeenCalled();
    worker.wechsle(state);
    await lauf;

    expect(neuLaden).toHaveBeenCalledTimes(1);
    neuLaden.mockRestore();
  });

  it('wartet bei langsamer Installation laenger als 30 s', async () => {
    const neuLaden = spyOn(location, 'reload').mockImplementation(() => undefined);
    vi.useFakeTimers();
    const worker = installierenderWorker();

    const lauf = aktualisiereApp(async () => undefined);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    vi.advanceTimersByTime(30000);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(neuLaden).not.toHaveBeenCalled();
    worker.wechsle('activated');
    await lauf;

    neuLaden.mockRestore();
  });
});

describe('setVersionOutdated', () => {
  afterEach(() => resetSnackbarStore());

  it('ersetzt nach dem Klick den Hinweis sofort durch eine Ladeanzeige', () => {
    const neuLaden = spyOn(location, 'reload').mockImplementation(() => undefined);
    setVersionOutdated(async () => undefined);
    const knopf = getSnackbarsSnapshot()[0].actions[0];

    knopf.function?.();

    expect(knopf.dismiss).toBe(true);
    expect(getSnackbarsSnapshot()[1]?.message).toContain('Die neue Version wird geladen');
    neuLaden.mockRestore();
  });
});
