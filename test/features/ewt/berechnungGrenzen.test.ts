import { beforeEach, describe, expect, it } from 'bun:test';
import '@/app/features';
import berechnung from '@/features/ewt/parts/berechnung';
import Storage from '@/shared/lib/storage/Storage';

/** Ein EWT-Tag im Maerz mit gleichen Wohnungs- und Taetigkeitszeiten. */
const bucket = (von: string, bis: string) =>
  berechnung.aggregate(
    { EWT: [{ Tag: '2026-03-03', Buchungstag: '2026-03-03', abWE: von, anWE: bis, ab1E: von, an1E: bis }] } as never,
    3,
  );

describe('EWT-Grenzen zaehlen erst ab der ersten Minute darueber', () => {
  beforeEach(() => Storage.set('Jahr', 2026));

  it.each([
    ['06:00', '14:00', { A8: 0, A14: 0, S8: 0 }],
    ['06:00', '14:01', { A8: 1, A14: 0, S8: 1 }],
    ['06:00', '20:00', { A8: 1, A14: 0, S8: 1 }],
    ['06:00', '20:01', { A8: 0, A14: 1, S8: 1 }],
  ])('%s bis %s', (von, bis, erwartet) => {
    expect(bucket(von, bis)).toMatchObject(erwartet);
  });
});

describe('EWT-Nachtschicht ueber Silvester', () => {
  const silvester = { Tag: '2026-12-31', Buchungstag: '2027-01-01', abWE: '19:00', anWE: '07:00' };
  const anzahl = (jahr: number, monat: number) => {
    Storage.set('Jahr', jahr);
    return berechnung.aggregate({ EWT: [silvester] } as never, monat);
  };

  it('zaehlt nur im Januar des Folgejahres', () => {
    expect(anzahl(2027, 1)).toMatchObject({ A8: 1 });
    expect(anzahl(2027, 12)).toMatchObject({ A8: 0 });
    expect(anzahl(2026, 1)).toMatchObject({ A8: 0 });
    expect(anzahl(2026, 12)).toMatchObject({ A8: 0 });
  });
});
