import { describe, expect, it } from 'bun:test';
import '@/app/features';
import berechnung from '@/features/ez/parts/berechnung';
import { summeGeldwertGruppe } from '@/shared/lib/pdf/zulagenWerte';
import type { IDatenN, IVorgabenGeldType } from '@/types';

const geld = { A: 1, B: 2, C: 2.16, Fahrentsch: 6.65, SIPO: 0.44, GKR: 6.36 } as IVorgabenGeldType;

/** Eine Zeile je Tag im März mit den angegebenen Zulagen. */
const tage = (...zulagen: [string, number][][]): IDatenN[] =>
  zulagen.map(
    (liste, index) =>
      ({
        Tag: `${String(index + 1).padStart(2, '0')}.03.2026`,
        Zulagen: liste.map(([Typ, Wert]) => ({ Typ, Wert })),
      }) as IDatenN,
  );

/** Euro-Summe der Berechnung-Seite. */
const berechnet = (rows: IDatenN[]) =>
  berechnung.calc(berechnung.aggregate({ N: rows }, 3), { tarifKraft: 'Tarifkraft', geld, monat: 3 }).summe;

/** Euro-Summe der PDF-Fußzeile über dieselben Zeilen. */
const gedruckt = (rows: IDatenN[]) =>
  summeGeldwertGruppe(rows as never, { quelle: 'Zulagen', schluessel: 'Typ', wert: 'Wert' } as never, geld);

describe('Erschwerniszulagen: Berechnen und PDF zählen gleich', () => {
  it.each([
    ['eine Zulage an 3 Tagen je 80 min = 4 h', tage([['811', 80]], [['811', 80]], [['811', 80]]), 4 * 2],
    ['zwei Zulagen je 80 min werden einzeln gerundet', tage([['820', 80]], [['827', 80]]), 2 * 2],
    ['839 an zwei Tagen', tage([['839', 1]], [['839', 1]]), 2 * 19.44],
    ['Körperreinigung und Fahrentschädigung', tage([['218', 1]], [['040', 1]]), 6.36 + 6.65],
  ])('%s', (_titel, rows, euro) => {
    expect(berechnet(rows)).toBeCloseTo(euro, 2);
    expect(gedruckt(rows)).toBeCloseTo(euro, 2);
  });
});
