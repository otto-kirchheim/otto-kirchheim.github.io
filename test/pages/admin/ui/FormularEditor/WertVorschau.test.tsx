import { describe, expect, it } from 'bun:test';
import { render } from '@test/reactRender';

import { WertVorschau } from '@/pages/admin/ui/FormularEditor/WertVorschau';
import type { FormatEingabe } from '@/shared/lib/pdf/formatEingaben';

function renderWertVorschau(text: string, eingaben?: FormatEingabe[]): HTMLDivElement {
  const container = document.createElement('div');
  render(<WertVorschau text={text} eingaben={eingaben} />, container);
  return container;
}

describe('WertVorschau', () => {
  it('zeigt "(leer)" bei leerem Text', () => {
    const container = renderWertVorschau('');
    expect(container.querySelector('em')?.textContent).toBe('(leer)');
    expect(container.querySelector('.schrift-mono')).toBeNull();
  });

  it('zeigt den Text monospaced, wenn nicht leer', () => {
    const container = renderWertVorschau('Beispielwert');
    expect(container.querySelector('.schrift-mono')?.textContent).toBe('Beispielwert');
    expect(container.querySelector('em')).toBeNull();
  });

  describe('Abgleich mit der Eingabe', () => {
    it('zeigt Eingabe, Art und Ausgabe; ohne Warnung bei passendem Format', () => {
      const container = renderWertVorschau('15.03.2026', [{ roh: '2026-03-15', format: 'DD.MM.YYYY' }]);
      const zeile = container.querySelector('[data-testid="format-vergleich"]')!;
      expect(zeile.textContent).toContain('2026-03-15');
      expect(zeile.textContent).toContain('(Datum)');
      expect(zeile.textContent).toContain('15.03.2026');
      expect(container.querySelector('[role="note"]')).toBeNull();
    });

    it('warnt, wenn das Format nicht zur Eingabe passt', () => {
      const container = renderWertVorschau('07:30', [{ roh: '07:30', format: '#.##0,00 €' }]);
      const hinweis = container.querySelector('[role="note"]')!;
      expect(hinweis.className).toContain('farbe-warnung');
      expect(hinweis.textContent).toContain('Zahlenmuster wirkt nicht');
    });

    it('benennt leere Eingabe und leere Ausgabe, zeigt die Quelle bei mehreren Paaren', () => {
      const container = renderWertVorschau('', [{ roh: undefined, format: 'DD.MM.YYYY', quelle: 'Tag' }]);
      const zeile = container.querySelector('[data-testid="format-vergleich"]')!;
      expect(zeile.textContent).toContain('Tag:');
      expect(zeile.textContent).toContain('(leer)');
    });

    it('ohne eingaben unverändert (nur die Vorschau-Zeile)', () => {
      const container = renderWertVorschau('x');
      expect(container.querySelector('[data-testid="format-vergleich"]')).toBeNull();
    });
  });
});
