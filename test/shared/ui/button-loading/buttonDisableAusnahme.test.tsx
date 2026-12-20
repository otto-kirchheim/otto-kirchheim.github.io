import { afterEach, describe, expect, it } from 'bun:test';

import { mount, unmount } from '@/shared/lib/react-root/reactRoot';
import buttonDisable from '@/shared/ui/button-loading/buttonDisable';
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
