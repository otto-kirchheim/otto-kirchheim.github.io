import { beforeEach, describe, expect, it } from 'bun:test';
import '@/app/features';
import { syncLoadedYearResources } from '@/app/session/loadUserDaten.sync';
import berechnungBer from '@/features/ber/parts/berechnung';
import berechnungEwt from '@/features/ewt/parts/berechnung';
import { markiereEinstellungenOffen } from '@/shared/lib/storage/offeneEinstellungen';
import Storage from '@/shared/lib/storage/Storage';

const STAND = Date.parse('2026-03-01T00:00:00.000Z');
const profil = (Vorname: string) => ({ Pers: { Vorname } }) as never;

function lade(serverName: string, serverStand: string, isJahreswechsel = false) {
  return syncLoadedYearResources({
    vorgabenU: profil(serverName),
    resources: {},
    serverTimestamps: { VorgabenU: serverStand } as never,
    isJahreswechsel,
  });
}

describe('offene Einstellungen beim Laden', () => {
  beforeEach(() => {
    localStorage.clear();
    Storage.setWithTimestamp('VorgabenU', profil('alt'), STAND);
  });

  function aendereLokal(): void {
    markiereEinstellungenOffen();
    Storage.set('VorgabenU', profil('lokal'));
  }

  it('uebernimmt ohne Merker den Server-Stand und setzt keinen', () => {
    expect(lade('server', '2026-04-01T00:00:00.000Z').vorgabenU).toEqual(profil('server'));
    expect(Storage.check('VorgabenUOffen')).toBe(false);
  });

  it('behaelt die offene Aenderung ohne Rueckfrage, wenn der Server nicht neuer ist', () => {
    aendereLokal();
    const ergebnis = lade('alt', '2026-03-01T00:00:00.000Z');

    expect(ergebnis.vorgabenU).toEqual(profil('lokal'));
    expect(ergebnis.vorhanden).toEqual([]);
  });

  it('fragt nach, wenn der Server inzwischen geaendert wurde -- auch beim erneuten Laden und Jahreswechsel', () => {
    aendereLokal();
    for (const jahreswechsel of [false, false, true]) {
      const ergebnis = lade('server', '2026-04-01T00:00:00.000Z', jahreswechsel);

      expect(ergebnis.vorgabenU).toEqual(profil('lokal'));
      expect(ergebnis.vorhanden.map(u => u.beschreibung)).toEqual(['Persönliche Daten']);
      expect(ergebnis.dataServer.vorgabenU).toEqual(profil('server'));
      // Wie beim Laden der Einstellungen-Maske: der lokale Zeitstempel wird dabei auf "jetzt" gesetzt.
      Storage.set('VorgabenU', ergebnis.vorgabenU);
    }
  });

  it('verwirft den Merker, wenn der Server denselben Inhalt hat', () => {
    aendereLokal();
    lade('lokal', '2026-04-01T00:00:00.000Z');

    expect(Storage.check('VorgabenUOffen')).toBe(false);
  });
});

describe('Berechnung ohne erste Teilsumme', () => {
  const geld = { Tarifkraft: 10, LRE1: 20, PrivatPKWTarif: 0.5, TE14: 30, BE14: 40 } as never;

  it('Bereitschaft: LRE und Privat-km ohne Bereitschaftsminuten', () => {
    const kontext = { tarifKraft: 'Tarifkraft', geld } as never;
    expect(berechnungBer.calc({ B: 0, L1: 1, L2: 0, L3: 0, K: 10 } as never, kontext).summe).toBe(25);
  });

  it('EWT: nur Abwesenheiten ueber 14 Stunden', () => {
    const bucket = { A8: 0, A14: 1, A24: 0, S8: 0, S14: 1 } as never;
    expect(berechnungEwt.calc(bucket, { tarifKraft: 'Tarifkraft', geld } as never).summe).toBe(30);
    expect(berechnungEwt.calc(bucket, { tarifKraft: 'Besoldungsgruppe A 8', geld } as never).summe).toBe(40);
  });
});
