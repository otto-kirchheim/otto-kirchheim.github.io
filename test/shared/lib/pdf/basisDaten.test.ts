import { describe, expect, it } from 'bun:test';
import type { IVorgabenGeld, IVorgabenU } from '@/types';
import { baueBasisDaten, vorgabenGeldImMonat } from '@/shared/lib/pdf/basisDaten';

describe('vorgabenGeldImMonat', () => {
  const vorgaben = { 1: { a: 1, b: 2 }, 3: { b: 5 }, 6: { c: 9 } } as unknown as IVorgabenGeld;

  it('Monat 1 ist die Basis', () => {
    expect(vorgabenGeldImMonat(vorgaben, 1)).toEqual({ a: 1, b: 2 } as never);
  });

  it('spätere Monate führen die Änderungen bis zum Monat zusammen', () => {
    expect(vorgabenGeldImMonat(vorgaben, 2)).toEqual({ a: 1, b: 2 } as never);
    expect(vorgabenGeldImMonat(vorgaben, 3)).toEqual({ a: 1, b: 5 } as never);
    expect(vorgabenGeldImMonat(vorgaben, 12)).toEqual({ a: 1, b: 5, c: 9 } as never);
  });

  it('ohne Änderungen ab Monat 2 bleibt es bei Monat 1', () => {
    const nurEins = { 1: { a: 1 } } as unknown as IVorgabenGeld;
    expect(vorgabenGeldImMonat(nurEins, 7)).toEqual({ a: 1 } as never);
  });
});

describe('baueBasisDaten', () => {
  const vorgabenU = {
    Pers: { Vorname: 'Max', Nachname: 'Muster', OE: 'V.IW-MI-N-KSL-IL 03', TB: 'Tarifkraft' },
    Fahrzeit: [{ key: 'A', text: 'Ort', value: '00:10' }],
  } as unknown as IVorgabenU;

  it('setzt Name, zerlegt die OE in Ebenen und übernimmt Monat, Jahr und Geld-Vorgaben', () => {
    const daten = baueBasisDaten(vorgabenU, { PrivatPKWTarif: 0.3 } as never, 3, 2026) as {
      VorgabenU: { Pers: { Name: string; OE: string[] }; Fahrzeit: unknown[] };
      VorgabenGeld: unknown;
      Monat: number;
      Jahr: number;
    };
    expect(daten.VorgabenU.Pers.Name).toBe('Muster, Max');
    expect(Array.isArray(daten.VorgabenU.Pers.OE)).toBe(true);
    expect(daten.VorgabenU.Pers.OE.length).toBeGreaterThan(1);
    expect(daten.VorgabenU.Fahrzeit).toHaveLength(1);
    expect(daten.VorgabenGeld).toEqual({ PrivatPKWTarif: 0.3 });
    expect([daten.Monat, daten.Jahr]).toEqual([3, 2026]);
  });
});
