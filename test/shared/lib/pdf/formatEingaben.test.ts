import { describe, expect, it } from 'bun:test';
import type { Daten, Feld, Spalte } from '@otto-kirchheim/nebengeld-shared';
import { feldFormatEingaben, sonderZeileFormatEingaben, spalteFormatEingaben } from '@/shared/lib/pdf/formatEingaben';
import type { Kontext } from '@/shared/lib/pdf/wert';

const kontext: Kontext = {
  $seite: {},
  $bisher: {},
  $laufend: {},
  $alle: { haupt: [{ betrag: 2 }, { betrag: 3.5 }] },
  seite: 1,
  seiten: 1,
  listen: {},
  heute: new Date(2026, 2, 15),
  digitaleSignatur: false,
};
const daten: Daten = { Tag: '2026-03-15', Beginn: '07:30', Namen: { Vor: 'A', Nach: 'B' } };
const feld = (teil: Partial<Feld>): Feld => ({ x: 0, y: 0, size: 10, ...teil });

describe('feldFormatEingaben', () => {
  it('direkter Wert: Rohwert vom Datenpfad plus Format', () => {
    expect(feldFormatEingaben(feld({ format: 'DD.MM.YYYY' }), 'Tag', daten, kontext)).toEqual([
      { roh: '2026-03-15', format: 'DD.MM.YYYY' },
    ]);
  });

  it('ohne oder mit ungültigem Format nichts', () => {
    expect(feldFormatEingaben(feld({}), 'Tag', daten, kontext)).toEqual([]);
    expect(feldFormatEingaben(feld({ format: 'datum' }), 'Tag', daten, kontext)).toEqual([]);
  });

  it('Verkettung: je Quelle ein Paar', () => {
    const paare = feldFormatEingaben(
      feld({ quellen: ['Namen.Vor', 'Namen.Nach'], format: '@grossbuchstaben' }),
      'x',
      daten,
      kontext,
    );
    expect(paare.map(p => [p.quelle, p.roh])).toEqual([
      ['Namen.Vor', 'A'],
      ['Namen.Nach', 'B'],
    ]);
  });

  it('Text: je {Pfad:Format}-Platzhalter ein Paar, {heute} und ungültige Formate entfallen', () => {
    const paare = feldFormatEingaben(
      feld({ text: 'Am {Tag:DD.MM.} um {Beginn:HH:mm}, {heute:DD.MM.YYYY} {Tag:datum} {Namen.Vor}' }),
      'x',
      daten,
      kontext,
    );
    expect(paare).toEqual([
      { roh: '2026-03-15', format: 'DD.MM.', quelle: 'Tag' },
      { roh: '07:30', format: 'HH:mm', quelle: 'Beginn' },
    ]);
  });

  it('Aggregation: Rohwert der Summe', () => {
    const paare = feldFormatEingaben(
      feld({ format: '#.##0,00 €', berechnet: { op: 'summe', ueber: '$alle', feld: 'betrag' } }),
      'gesamt',
      daten,
      kontext,
    );
    expect(paare).toEqual([{ roh: 5.5, format: '#.##0,00 €' }]);
  });

  it('Bedingung und Listenkopf haben keinen Eingabewert', () => {
    expect(
      feldFormatEingaben(feld({ format: 'DD', wenn: { feld: 'Tag', werte: ['x'], dann: 'X' } }), 'a', daten, kontext),
    ).toEqual([]);
  });
});

describe('spalteFormatEingaben', () => {
  const spalte = (teil: Partial<Spalte>): Spalte => ({ key: 'Tag', x: 0, size: 10, ...teil });

  it('Wert der Beispielzeile', () => {
    expect(spalteFormatEingaben(spalte({ format: 'dd' }), { Tag: '2026-03-15' })).toEqual([
      { roh: '2026-03-15', format: 'dd' },
    ]);
  });

  it('Zeilenrechnung: Ergebnis als Rohwert', () => {
    const paare = spalteFormatEingaben(
      spalte({ key: 'Dauer', format: 'H:mm', berechnet: { op: 'zeitdifferenz', operanden: ['Ende', 'Beginn'] } }),
      { Beginn: '07:00', Ende: '15:30' },
    );
    expect(paare).toEqual([{ roh: 510, format: 'H:mm' }]);
  });

  it('Bedingungs- und Listenspalten sowie fehlendes Format liefern nichts', () => {
    expect(spalteFormatEingaben(spalte({}), { Tag: 'x' })).toEqual([]);
    expect(spalteFormatEingaben(spalte({ format: 'DD', wenn: { feld: 'a', werte: ['x'], dann: 'X' } }), {})).toEqual(
      [],
    );
    expect(spalteFormatEingaben(spalte({ format: 'DD', listenPlatz: { gruppe: 'g', index: 0 } }), {})).toEqual([]);
  });
});

describe('sonderZeileFormatEingaben', () => {
  const spalte: Spalte = { key: 'betrag', x: 0, size: 10, format: '#.##0,00 €' };

  it('Summe: Rohwert der Summe über die Zeilen', () => {
    const rows = [{ betrag: 2 }, { betrag: 3.5 }];
    expect(sonderZeileFormatEingaben({ spaltenIndex: 0, art: 'summe' }, spalte, 'haupt', rows, daten, kontext)).toEqual(
      [{ roh: 5.5, format: '#.##0,00 €' }],
    );
  });

  it('Überschrift hat keinen Rohwert; Zellformat sticht Spaltenformat', () => {
    expect(sonderZeileFormatEingaben({ spaltenIndex: 0, art: 'kopf' }, spalte, 'haupt', [], daten, kontext)).toEqual(
      [],
    );
    const paare = sonderZeileFormatEingaben(
      { spaltenIndex: 0, art: 'summe', format: '0' },
      spalte,
      'haupt',
      [{ betrag: 1 }],
      daten,
      kontext,
    );
    expect(paare[0]?.format).toBe('0');
  });
});
