import { afterEach, describe, expect, it, spyOn } from 'bun:test';

import { mount, unmount } from '@/shared/lib/react-root/reactRoot';
import buttonDisable, {
  aktualisiereButtonSperre,
  sperreFuerVeralteteVersion,
} from '@/shared/ui/button-loading/buttonDisable';
import { setVersionVeraltetSperre } from '@/shared/ui/button-loading/globalDisableStore';
import DBLoadingButton from '@/shared/ui/button-loading/DBLoadingButton';

/**
 * Liest den Sperrzustand eines gerenderten Buttons.
 *
 * @param id - Id des Buttons.
 * @returns `disabled` des Elements.
 */
const gesperrt = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`)!.disabled;

describe('buttonDisable mit Ausnahme', () => {
  const container = document.createElement('div');

  afterEach(() => {
    buttonDisable(false);
    unmount(container);
    container.remove();
  });

  it('laesst den ausgenommenen DBLoadingButton auch nach dem Re-Render frei', async () => {
    document.body.appendChild(container);
    mount(
      container,
      <div>
        <DBLoadingButton id="btnAuswaehlen" data-disabler>
          Auswählen
        </DBLoadingButton>
        <DBLoadingButton id="btnSave" data-disabler>
          Speichern
        </DBLoadingButton>
      </div>,
    );

    buttonDisable(true, 'btnAuswaehlen');
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(gesperrt('btnAuswaehlen')).toBe(false);
    expect(gesperrt('btnSave')).toBe(true);

    buttonDisable(true);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(gesperrt('btnAuswaehlen')).toBe(true);
  });
});

describe('Sperrgruende offline und veraltete Version', () => {
  const container = document.createElement('div');

  /** Wartet, bis React die Store-Aenderung uebernommen hat. */
  const warte = () => new Promise(resolve => setTimeout(resolve, 0));
  /** Meldet den Browser als online oder offline und wertet die Sperre neu aus. */
  const verbindung = async (online: boolean) => {
    spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
    aktualisiereButtonSperre();
    await warte();
  };

  afterEach(async () => {
    setVersionVeraltetSperre(false);
    await verbindung(true);
    buttonDisable(false);
    unmount(container);
    container.remove();
  });

  /** Mountet je einen lokalen und einen servergebundenen Button, als React- und als nativen Button. */
  const mounte = () => {
    document.body.appendChild(container);
    mount(
      container,
      <div>
        <DBLoadingButton id="btnDownload" data-disabler data-offline-ok>
          PDF
        </DBLoadingButton>
        <DBLoadingButton id="btnAuswaehlen" data-disabler>
          Auswählen
        </DBLoadingButton>
        <button id="btnZb" data-disabler data-offline-ok>
          Berechnen
        </button>
        <button id="btnAdmin" data-disabler>
          Admin
        </button>
      </div>,
    );
  };

  it('sperrt offline nur die Buttons ohne data-offline-ok, auch trotz Ausnahme', async () => {
    mounte();
    await verbindung(false);

    expect(['btnDownload', 'btnZb', 'btnAuswaehlen', 'btnAdmin'].map(gesperrt)).toEqual([false, false, true, true]);

    buttonDisable(true, 'btnAuswaehlen');
    await warte();
    expect(gesperrt('btnAuswaehlen')).toBe(true);

    buttonDisable(false);
    await verbindung(true);
    expect(gesperrt('btnAuswaehlen')).toBe(false);
    expect(gesperrt('btnAdmin')).toBe(false);
  });

  it('bleibt bei veralteter Version gesperrt, auch nach Freigabe und Wieder-online', async () => {
    mounte();
    sperreFuerVeralteteVersion();
    await verbindung(false);
    await verbindung(true);
    buttonDisable(false);
    await warte();

    expect(['btnDownload', 'btnZb', 'btnAuswaehlen', 'btnAdmin'].map(gesperrt)).toEqual([true, true, true, true]);
  });
});
