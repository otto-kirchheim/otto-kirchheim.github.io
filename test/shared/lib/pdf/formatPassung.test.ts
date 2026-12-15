import { describe, expect, it } from 'bun:test';
import { pruefeFormatPassung, wertArt } from '@/shared/lib/pdf/formatPassung';

describe('wertArt', () => {
  it.each([
    [null, 'leer'],
    [undefined, 'leer'],
    ['', 'leer'],
    [true, 'boolean'],
    ['false', 'boolean'],
    [[1, 2], 'liste'],
    [new Date(2026, 2, 15), 'datum'],
    [{ a: 1 }, 'objekt'],
    [5, 'zahl'],
    [Number.NaN, 'leer'],
    [[], 'leer'],
    [['', null], 'leer'],
    [1.7e12, 'zeitstempel'],
    ['07:30', 'uhrzeit'],
    ['2026-03-15', 'datum'],
    ['2026-03-15T07:30:00.000Z', 'datum'],
    ['15.03.2026', 'datum'],
    ['12', 'zahl'],
    ['-3.5', 'zahl'],
    ['Mustermann', 'text'],
  ])('%p ist %s', (roh, art) => {
    expect(wertArt(roh)).toBe(art as never);
  });
});

describe('pruefeFormatPassung', () => {
  it('passt: keine Meldung, Ausgabe wie der Renderer', () => {
    expect(pruefeFormatPassung('2026-03-15', 'DD.MM.YYYY')).toMatchObject({ ausgabe: '15.03.2026', art: 'datum' });
    expect(pruefeFormatPassung('2026-03-15', 'DD.MM.YYYY').hinweis).toBeUndefined();
    expect(pruefeFormatPassung(1234.5, '#.##0,00 €')).toMatchObject({ ausgabe: '1.234,50 €' });
    expect(pruefeFormatPassung(1234.5, '#.##0,00 €').hinweis).toBeUndefined();
    expect(pruefeFormatPassung('07:30', 'HH:mm').hinweis).toBeUndefined();
    expect(pruefeFormatPassung(['a', 'b'], '@liste').ausgabe).toBe('a / b');
    expect(pruefeFormatPassung(true, '@jaNein').ausgabe).toBe('Ja');
  });

  it('Zahlenmuster auf Datum/Uhrzeit/Text: Warnung, Wert bleibt unverändert', () => {
    for (const roh of ['2026-03-15', '07:30', 'Mustermann']) {
      const passung = pruefeFormatPassung(roh, '#.##0,00 €');
      expect(passung.stufe).toBe('warnung');
      expect(passung.hinweis).toContain('Zahlenmuster wirkt nicht');
      expect(passung.ausgabe).toBe(roh);
    }
  });

  it('Datumsmuster auf Uhrzeit, Zahl und Text: Warnung', () => {
    const uhrzeit = pruefeFormatPassung('07:30', 'DD.MM.YYYY');
    expect(uhrzeit.stufe).toBe('warnung');
    expect(uhrzeit.hinweis).toContain('Uhrzeit ohne Datum');
    expect(uhrzeit.ausgabe).toBe('');
    expect(pruefeFormatPassung(5000, 'DD.MM.YYYY').hinweis).toContain('Zeitstempel');
    expect(pruefeFormatPassung('abc', 'DD.MM.YYYY').stufe).toBe('warnung');
  });

  it('Zeitmuster: Uhrzeit und Datum passen, Zahl ist Minuten (Info), Text warnt', () => {
    expect(pruefeFormatPassung('07:30', 'H:mm').hinweis).toBeUndefined();
    expect(pruefeFormatPassung('2026-03-15T07:30:00', 'HH:mm').hinweis).toBeUndefined();
    const minuten = pruefeFormatPassung(90, 'H:mm');
    expect(minuten).toMatchObject({ ausgabe: '1:30', stufe: 'info' });
    expect(pruefeFormatPassung('abc', 'H:mm').stufe).toBe('warnung');
  });

  it('Monatsmuster: 1-12 als Monatsnummer, 13 warnt', () => {
    expect(pruefeFormatPassung(3, 'MMMM')).toMatchObject({ ausgabe: 'März', stufe: 'info' });
    expect(pruefeFormatPassung(13, 'MMMM')).toMatchObject({ ausgabe: '', stufe: 'warnung' });
    expect(pruefeFormatPassung('2026-03-15', 'MMMM').hinweis).toBeUndefined();
  });

  it('Tagesmuster: Tag als Ziffern oder Datum', () => {
    expect(pruefeFormatPassung('13', 'DD')).toMatchObject({ ausgabe: '13', stufe: 'info' });
    expect(pruefeFormatPassung('2026-03-05', 'DD')).toMatchObject({ ausgabe: '05' });
    expect(pruefeFormatPassung('2026-03-05', 'DD').hinweis).toBeUndefined();
    expect(pruefeFormatPassung('32', 'DD').stufe).toBe('warnung');
  });

  it('Schlüsselwörter: @liste/@oe brauchen eine Liste, @jaNein ein Boolean', () => {
    expect(pruefeFormatPassung('Einzeln', '@liste').stufe).toBe('info');
    expect(pruefeFormatPassung('V.IW', '@oe').stufe).toBe('info');
    expect(pruefeFormatPassung(['V', 'IW'], '@oe').hinweis).toBeUndefined();
    expect(pruefeFormatPassung('ja', '@jaNein')).toMatchObject({ ausgabe: 'Nein', stufe: 'warnung' });
    expect(pruefeFormatPassung(['a'], '@grossbuchstaben').stufe).toBe('warnung');
    expect(pruefeFormatPassung('abc', '@grossbuchstaben').ausgabe).toBe('ABC');
  });

  it('Zahlenmuster passt auch zu einem Zeitstempel', () => {
    expect(pruefeFormatPassung(1.7e12, '#,##0').stufe).toBeUndefined();
  });

  it('Zeitmuster warnt bei Datum ohne Uhrzeit und bei Zeitstempel, nicht bei Datum mit Uhrzeit', () => {
    expect(pruefeFormatPassung('2026-03-15', 'HH:mm').stufe).toBe('warnung');
    expect(pruefeFormatPassung(1.7e12, 'HH:mm').stufe).toBe('warnung');
    expect(pruefeFormatPassung('2026-03-15T08:30:00', 'HH:mm').hinweis).toBeUndefined();
  });

  it('Tag/Monat/Datum: Zahlen außerhalb des Bereichs und Booleans bleiben leer und warnen', () => {
    expect(pruefeFormatPassung(90, 'DD')).toMatchObject({ ausgabe: '', stufe: 'warnung' });
    expect(pruefeFormatPassung(1234.5, 'MMMM')).toMatchObject({ ausgabe: '', stufe: 'warnung' });
    expect(pruefeFormatPassung(true, 'DD.MM.YYYY')).toMatchObject({ ausgabe: '', stufe: 'warnung' });
    expect(pruefeFormatPassung('5', 'DD.MM.YYYY')).toMatchObject({ ausgabe: '', stufe: 'warnung' });
  });

  it('leere Liste ist leer, kein falscher Warnhinweis', () => {
    expect(pruefeFormatPassung([], '@liste')).toMatchObject({ art: 'leer', stufe: 'info' });
  });

  it('leere Eingabe: nur Information', () => {
    expect(pruefeFormatPassung(undefined, 'DD.MM.YYYY')).toMatchObject({ art: 'leer', ausgabe: '', stufe: 'info' });
  });

  it('ungültiges Muster: keine zusätzliche Meldung (die Syntaxmeldung steht schon im Editor)', () => {
    expect(pruefeFormatPassung('x', 'datum').hinweis).toBeUndefined();
  });
});
