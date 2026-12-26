import { describe, expect, it } from 'bun:test';
import '@/app/features';
import berechnung from '@/features/ewt/parts/berechnung';

/** Ein EWT-Tag im Maerz mit gleichen Wohnungs- und Taetigkeitszeiten. */
const bucket = (von: string, bis: string) =>
  berechnung.aggregate(
    { EWT: [{ Tag: '2026-03-03', Buchungstag: '2026-03-03', abWE: von, anWE: bis, ab1E: von, an1E: bis }] } as never,
    3,
  );

describe('EWT-Grenzen zaehlen erst ab der ersten Minute darueber', () => {
  it.each([
    ['06:00', '14:00', { A8: 0, A14: 0, S8: 0 }],
    ['06:00', '14:01', { A8: 1, A14: 0, S8: 1 }],
    ['06:00', '20:00', { A8: 1, A14: 0, S8: 1 }],
    ['06:00', '20:01', { A8: 0, A14: 1, S8: 1 }],
  ])('%s bis %s', (von, bis, erwartet) => {
    expect(bucket(von, bis)).toMatchObject(erwartet);
  });
});
