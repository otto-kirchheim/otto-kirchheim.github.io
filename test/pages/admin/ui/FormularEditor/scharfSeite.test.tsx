import { beforeAll, describe, expect, it, mock } from 'bun:test';
import '@/app/features';
import { ladeAdminFeatures } from '@/pages/admin/adminFeatures';
import type { Konfig } from '@/pages/admin/ui/FormularEditor/FormularEditor';
import { klick, knoepfe, zeige } from './editorHelfer';

// Die Zeichenfläche braucht ein echtes PDF; hier zählt nur, ob etwas scharf ist.
mock.module('@/pages/admin/ui/FormularEditor/PdfCanvas', () => ({
  PdfCanvas: (p: { scharfGeschaltet: boolean }) => (
    <div data-testid="flaeche" data-scharf={String(p.scharfGeschaltet)} />
  ),
}));

const { FormularEditor } = await import('@/pages/admin/ui/FormularEditor/FormularEditor');

beforeAll(async () => {
  await ladeAdminFeatures();
});

const seite = () => ({ quelle: 0, bereiche: [], felder: { name: { x: 1, y: 1, size: 8 } } });

function rendere() {
  const start: Konfig = { seiten: [seite(), seite()], tabellen: {} };
  const gerendert = zeige(start, (wert, setze) => (
    <FormularEditor formular="ez" datei={new File([], 'v.pdf')} value={wert} onChange={setze} />
  ));
  const scharf = () => gerendert.container.querySelector('[data-testid="flaeche"]')!.getAttribute('data-scharf');
  const schalteScharf = () =>
    klick([...gerendert.container.querySelectorAll('button')].find(b => b.textContent?.includes('Rechteck auf'))!);
  return { ...gerendert, scharf, schalteScharf };
}

describe('FormularEditor: Scharfschaltung beim Seitenwechsel', () => {
  it('entschärft beim Wechsel, Anlegen und Entfernen einer Seite, nicht beim erneuten Klick auf dieselbe', () => {
    const { container, scharf, schalteScharf } = rendere();

    schalteScharf();
    klick(knoepfe(container, 'Seite 1')[0]);
    expect(scharf()).toBe('true');
    klick(knoepfe(container, 'Seite 2')[0]);
    expect(scharf()).toBe('false');

    schalteScharf();
    klick(knoepfe(container, '+ Seite')[0]);
    expect(scharf()).toBe('false');

    klick(knoepfe(container, 'Seite 1')[0]);
    schalteScharf();
    klick(knoepfe(container, 'Seite 1 entfernen')[0]);
    expect(scharf()).toBe('false');
  });
});
