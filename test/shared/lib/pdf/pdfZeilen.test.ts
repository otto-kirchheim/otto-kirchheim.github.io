import { describe, expect, it } from 'bun:test';
import type { FeaturePdfContext } from '@/shared/lib/feature';
import { pdfZeilen } from '@/shared/lib/pdf/pdfZeilen';

const kontext = (tabellen?: FeaturePdfContext['tabellen']): FeaturePdfContext => ({
  monat: 3,
  jahr: 2026,
  vorgabenU: {} as never,
  vorgabenGeld: {} as never,
  tabellen,
});

describe('pdfZeilen', () => {
  it('liefert die übergebenen Zeilen, ohne die Tabelle im DOM zu brauchen', () => {
    const zeilen = [{ Tag: '15.03.2026' }];
    expect(pdfZeilen(kontext({ EA: zeilen }), 'EA')).toBe(zeilen as never);
  });

  it('liest sonst die Tabelle im Tab (ohne Tabelle bzw. Feature wirft das Lesen)', () => {
    expect(() => pdfZeilen(kontext(), 'EA')).toThrow();
    expect(() => pdfZeilen(kontext({ BZ: [] }), 'EA')).toThrow();
  });
});
