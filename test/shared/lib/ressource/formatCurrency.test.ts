import { describe, expect, it } from 'bun:test';
import { formatCurrency } from '@/shared/lib/ressource/berechnungWerte';

// Schreibt die Ausgabe der Intl-Daten fest (vor dem Sprung auf Bun 1.5 / CLDR 49 ermittelt).
const NBSP = '\u00a0';

describe('formatCurrency', () => {
  it.each([
    [0, `0,00${NBSP}€`],
    [1234.5, `1.234,50${NBSP}€`],
    [-7.005, `-7,01${NBSP}€`],
    [1234567.891, `1.234.567,89${NBSP}€`],
  ])('formatiert %p als deutschen Euro-Betrag', (wert, erwartet) => {
    expect(formatCurrency(wert)).toBe(erwartet);
  });
});
