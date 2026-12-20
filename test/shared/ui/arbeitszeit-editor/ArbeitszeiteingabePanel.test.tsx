import { afterEach, describe, expect, it } from 'bun:test';
import { createElement } from 'react';

import { flushExtern, mount, unmount } from '@/shared/lib/react-root/reactRoot';
import { normalizeAZ } from '@/shared/lib/ressource/fieldMapper';
import { ArbeitszeiteingabePanel } from '@/shared/ui/arbeitszeit-editor/ArbeitszeiteingabePanel';
import {
  getArbeitszeitPanelState,
  setArbeitszeitPanelState,
} from '@/shared/ui/arbeitszeit-editor/arbeitszeitPanelState';

describe('ArbeitszeiteingabePanel: Meldung an die Einstellungen', () => {
  const einstellungen = document.createElement('div');
  const vorlage = document.createElement('div');

  afterEach(() => {
    unmount(einstellungen);
    unmount(vorlage);
    setArbeitszeitPanelState(null);
  });

  it('der Vorlagen-Editor ueberschreibt den Stand der Einstellungen nicht', async () => {
    const eigene = { ...normalizeAZ(null), fahrzeit: '00:45' };
    mount(einstellungen, createElement(ArbeitszeiteingabePanel, { initialValues: eigene, fuerEinstellungen: true }));
    mount(vorlage, createElement(ArbeitszeiteingabePanel, { initialValues: normalizeAZ(null) }));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(getArbeitszeitPanelState()?.fahrzeit).toBe('00:45');
  });
});

describe('ArbeitszeiteingabePanel: zwei offene Zeitvarianten', () => {
  const container = document.createElement('div');

  afterEach(() => {
    unmount(container);
    container.remove();
    setArbeitszeitPanelState(null);
  });

  it('übernimmt beim Klick außerhalb beide', () => {
    const leer = normalizeAZ(null);
    const basis = { ...leer, frueh: { ...leer.frueh, default: leer.spaet.default } };
    document.body.appendChild(container);
    mount(
      container,
      <ArbeitszeiteingabePanel
        initialValues={{ ...basis, spaet: { ...basis.spaet, aktiv: true } }}
        fuerEinstellungen
      />,
    );
    const knoepfe = (wurzel: ParentNode, text: string) =>
      [...wurzel.querySelectorAll('button')].filter(button => button.textContent?.trim() === text);
    for (const knopf of knoepfe(container, 'Zeitvariante').slice(0, 2)) flushExtern(() => knopf.click());

    for (const gruppe of [...container.querySelectorAll<HTMLElement>('.gruppe')]) {
      flushExtern(() => knoepfe(gruppe, 'Fr')[0].click());
      const beginn = gruppe.querySelector<HTMLInputElement>('input[type="time"]')!;
      flushExtern(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(beginn, '04:10');
        beginn.dispatchEvent(new Event('input', { bubbles: true }));
        beginn.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }

    document.body.click();

    expect(getArbeitszeitPanelState()?.frueh.overrides).toEqual({ 5: { beginn: '04:10' } });
    expect(getArbeitszeitPanelState()?.spaet.overrides).toEqual({ 5: { beginn: '04:10' } });
    expect(container.querySelector('.gruppe')).toBeNull();
  });
});
