import { describe, expect, it } from 'bun:test';
import '@/app/features';
import ewtTage from '@/features/ewt/model/ewtAbwesenheit';
import calculateBuchungstagEwt from '@/features/ewt/model/calculateBuchungstagEwt';
import { baueEwtPdfDaten } from '@/features/ewt/model/pdfDaten';
import berechnung from '@/features/ewt/parts/berechnung';
import Storage from '@/shared/lib/storage/Storage';
import { VorgabenUMock } from '@test/mockData';
import type { IDatenEWT, IVorgabenBerechnungMonat, IVorgabenU } from '@/types';

/** EWT-Zeile nur mit den angegebenen Zeiten. */
const zeile = (Tag: string, zeiten: Partial<IDatenEWT>): IDatenEWT =>
  ({ Tag, Einsatzort: '', Schicht: 'T', berechnen: true, ...zeiten }) as IDatenEWT;

/** Datum und Stunden je Tag. */
const stunden = (rows: IDatenEWT[], beamter: boolean) =>
  ewtTage(rows, beamter).map(tag => [tag.datum, tag.wohnung / 60, tag.steuerfrei / 60]);

describe('ewtTage', () => {
  it('fasst mehrere Abwesenheiten eines Tages zusammen', () => {
    const rows = [
      zeile('2026-03-03', { abWE: '05:00', anWE: '10:00' }),
      zeile('2026-03-03', { abWE: '14:00', anWE: '18:00' }),
    ];
    expect(stunden(rows, false)).toEqual([['2026-03-03', 9, 9]]);
  });

  it('rechnet steuerfrei ab/an erste Tätigkeitsstätte, ohne Besuch auf dem Hin- oder Rückweg ab/an Wohnung', () => {
    const rows = [zeile('2026-03-03', { abWE: '06:00', ab1E: '07:00', anWE: '18:00' })];
    expect(stunden(rows, false)).toEqual([['2026-03-03', 12, 11]]);
  });

  it('zählt Tarifkräfte über Mitternacht am Tag mit dem größeren Anteil', () => {
    const rows = [zeile('2026-03-03', { abWE: '14:00', anWE: '09:00' })];
    expect(stunden(rows, false)).toEqual([['2026-03-03', 19, 19]]);
  });

  it('teilt Beamte an Mitternacht', () => {
    const rows = [zeile('2026-03-31', { abWE: '14:00', anWE: '09:00' })];
    expect(stunden(rows, true)).toEqual([
      ['2026-03-31', 10, 10],
      ['2026-04-01', 9, 9],
    ]);
    const [erster, zweiter] = ewtTage(rows, true);
    expect(erster!.abschnitte[0]!.zeiten).toEqual({ abWE: '14:00', anWE: '24:00' });
    expect(zweiter!.abschnitte[0]!.zeiten).toEqual({ abWE: '00:00', anWE: '09:00' });
  });

  it('teilt Beamte nicht bei Beginn nach 16 Uhr und Ende vor 8 Uhr', () => {
    // 6,5 h vor und 7,5 h nach Mitternacht: alles am Folgetag.
    expect(stunden([zeile('2026-03-03', { abWE: '17:30', anWE: '07:30' })], true)).toEqual([['2026-03-04', 14, 14]]);
    // Genau 16 bzw. 8 Uhr fallen nicht unter die Ausnahme.
    expect(stunden([zeile('2026-03-03', { abWE: '16:00', anWE: '07:00' })], true)).toHaveLength(2);
    expect(stunden([zeile('2026-03-03', { abWE: '17:00', anWE: '08:00' })], true)).toHaveLength(2);
  });

  it('nimmt eine Abfahrt vor Mitternacht zum Vortag, wenn die Arbeit danach beginnt', () => {
    const rows = [zeile('2026-03-04', { abWE: '23:30', beginE: '00:00', endeE: '09:00', anWE: '09:30' })];
    expect(stunden(rows, false)).toEqual([['2026-03-04', 10, 10]]);
  });

  it('zählt die Zeitumstellung mit', () => {
    expect(stunden([zeile('2026-10-25', { abWE: '01:30', anWE: '03:30' })], false)[0]![1]).toBe(3);
    expect(stunden([zeile('2026-03-29', { abWE: '01:30', anWE: '03:30' })], false)[0]![1]).toBe(1);
  });
});

describe('calculateBuchungstagEwt', () => {
  it('richtet sich nach der Abwesenheit von der Wohnung, nicht nach der Arbeitszeit', () => {
    const row = zeile('2026-03-03', { abWE: '18:00', beginE: '23:00', endeE: '05:00', anWE: '05:30' });
    expect(calculateBuchungstagEwt(row)).toBe('2026-03-03');
  });
});

describe('Berechnung und PDF zählen gleich', () => {
  const rows = [
    zeile('2026-03-03', { abWE: '05:00', anWE: '10:00' }),
    zeile('2026-03-03', { abWE: '14:00', anWE: '18:00' }),
    zeile('2026-03-31', { abWE: '14:00', anWE: '09:00' }),
  ];
  const pdf = (TB: IVorgabenU['Pers']['TB']) =>
    baueEwtPdfDaten({
      monat: 3,
      jahr: 2026,
      vorgabenU: { ...VorgabenUMock, Pers: { ...VorgabenUMock.Pers, TB } },
      vorgabenGeld: {} as never,
      tabellen: { EWT: rows },
    }).Daten.EWT;
  const bucket = () => {
    Storage.set('Jahr', 2026);
    return berechnung.aggregate({ EWT: rows }, 3) as IVorgabenBerechnungMonat['E'];
  };

  it('setzt Dauer und Haken nur in der letzten Zeile des Tages', () => {
    const zeilen = pdf('Tarifkraft');
    expect(zeilen.map(z => [z.Buchungstag, z.DauerWohnung, z.Wohnung8bis14, z.Wohnung14bis24])).toEqual([
      ['03', '', false, false],
      ['03', '9:00', true, false],
      ['31', '19:00', false, true],
    ]);
    expect(bucket()).toMatchObject({ A8: 1, A14: 1 });
  });

  it('druckt bei Beamten nur den Anteil des Monats', () => {
    const zeilen = pdf('Besoldungsgruppe A 8');
    expect(zeilen.map(z => [z.Buchungstag, z.DauerWohnung, z.anWE])).toEqual([
      ['03', '', '10:00'],
      ['03', '9:00', '18:00'],
      ['31', '10:00', '24:00'],
    ]);
    expect(bucket().Beamte).toMatchObject({ A8: 2, A14: 0 });
  });
});
