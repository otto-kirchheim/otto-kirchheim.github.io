import { afterEach, describe, expect, it } from 'bun:test';
import { createElement } from 'react';

import { mount, unmount } from '@/shared/lib/react-root/reactRoot';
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
