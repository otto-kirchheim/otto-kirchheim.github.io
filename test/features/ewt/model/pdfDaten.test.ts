import { describe, expect, it } from 'bun:test';
import { baueEwtPdfDaten, ewtAbgeleiteteWerte, ewtZeileDruckbar } from '@/features/ewt/model/pdfDaten';
import { VorgabenUMock } from '@test/mockData';

/** Summen eines Tages in Stunden. */
const tag = (wohnung: number, steuerfrei = wohnung, tkgStBesucht = true) => ({
  wohnung: wohnung * 60,
  steuerfrei: steuerfrei * 60,
  tkgStBesucht,
});

describe('ewtAbgeleiteteWerte', () => {
  it('formatiert beide Dauern als H:mm', () => {
    const werte = ewtAbgeleiteteWerte(tag(9.5, 9), false);
    expect(werte.DauerWohnung).toBe('9:30');
    expect(werte.DauerErsteTkgSt).toBe('9:00');
  });

  it('lässt die Dauer der ersten Tätigkeitsstätte ohne Besuch leer, kreuzt steuerfrei trotzdem an', () => {
    const werte = ewtAbgeleiteteWerte(tag(9, 9, false), false);
    expect(werte.DauerErsteTkgSt).toBe('');
    expect(werte.TkgSt8bis24).toBe(true);
  });

  it('zählt eine Stufe erst über ihrer Grenze', () => {
    expect(ewtAbgeleiteteWerte(tag(8), false).Wohnung8bis14).toBe(false);
    expect(ewtAbgeleiteteWerte(tag(8 + 1 / 60), false).Wohnung8bis14).toBe(true);
    expect(ewtAbgeleiteteWerte(tag(14), false).Wohnung8bis14).toBe(true);
    expect(ewtAbgeleiteteWerte(tag(14 + 1 / 60), false).Wohnung14bis24).toBe(true);
    expect(ewtAbgeleiteteWerte(tag(24), false).WohnungUeber24).toBe(false);
    expect(ewtAbgeleiteteWerte(tag(24), false).TkgStUeber24).toBe(false);
    expect(ewtAbgeleiteteWerte(tag(25), false).TkgStUeber24).toBe(true);
  });

  it('kreuzt BeamterUeber8Wohnung nur für Beamte über 8 h an', () => {
    expect(ewtAbgeleiteteWerte(tag(9), true).BeamterUeber8Wohnung).toBe(true);
    expect(ewtAbgeleiteteWerte(tag(9), false).BeamterUeber8Wohnung).toBe(false);
    expect(ewtAbgeleiteteWerte(tag(8), true).BeamterUeber8Wohnung).toBe(false);
  });
});

describe('ewtZeileDruckbar', () => {
  const keins = {
    Wohnung8bis14: false,
    Wohnung14bis24: false,
    WohnungUeber24: false,
    BeamterUeber8Wohnung: false,
    TkgSt8bis24: false,
    TkgStUeber24: false,
  };

  it('verwirft eine Zeile ohne angekreuztes Zeitband (Abwesenheit bis 8h)', () => {
    expect(ewtZeileDruckbar(keins)).toBe(false);
    expect(ewtZeileDruckbar(ewtAbgeleiteteWerte(tag(8, 7), false))).toBe(false);
  });

  it('behaelt eine Zeile, sobald ein Zeitband angekreuzt ist', () => {
    for (const feld of Object.keys(keins) as (keyof typeof keins)[]) {
      expect(ewtZeileDruckbar({ ...keins, [feld]: true })).toBe(true);
    }
    expect(ewtZeileDruckbar(ewtAbgeleiteteWerte(tag(8 + 1 / 60, 7), false))).toBe(true);
  });
});

describe('baueEwtPdfDaten ueber Silvester', () => {
  const silvester = {
    Tag: '2026-12-31',
    Buchungstag: '2027-01-01',
    Einsatzort: '',
    Schicht: 'N',
    abWE: '19:00',
    anWE: '07:00',
    berechnen: true,
  };
  const zeilen = (jahr: number, monat: number) =>
    baueEwtPdfDaten({
      monat,
      jahr,
      vorgabenU: VorgabenUMock,
      vorgabenGeld: {} as never,
      tabellen: { EWT: [silvester] },
    }).Daten.EWT.length;

  it('druckt die Schicht nur im Januar des Folgejahres', () => {
    expect(zeilen(2027, 1)).toBe(1);
    expect(zeilen(2027, 12)).toBe(0);
    expect(zeilen(2026, 1)).toBe(0);
    expect(zeilen(2026, 12)).toBe(0);
  });
});
