import { describe, expect, it } from 'bun:test';
import { classifyBzCoverage, resolveGap, resolvePartial } from '@/features/ber/model/bzCoverage';
import { zerlege } from '@/features/ber/model/bzGrenzen';
import dayjs from '@/shared/lib/date/configDayjs';
import type { IDatenBZ } from '@/types';

const bz = (Beginn: string, Ende: string, _id: string): IDatenBZ => ({
  Beginn: dayjs(Beginn).toISOString(),
  Ende: dayjs(Ende).toISOString(),
  Pause: 0,
  _id,
});

const april = bz('2026-04-30T07:00', '2026-05-01T00:00', 'apr');
const mai = bz('2026-05-01T00:00', '2026-05-01T08:00', 'mai');

describe('classifyBzCoverage an der Grenze zweier Zeiträume', () => {
  it('zählt einen Beginn auf der Grenze zum folgenden Zeitraum', () => {
    const result = classifyBzCoverage([april, mai], dayjs('2026-05-01T00:00'), dayjs('2026-05-01T01:00'));
    expect(result).toMatchObject({ kind: 'complete', startBz: { _id: 'mai' }, endBz: { _id: 'mai' } });
  });

  it('zählt ein Ende auf der Grenze zum vorherigen Zeitraum', () => {
    const result = classifyBzCoverage([mai, april], dayjs('2026-04-30T23:00'), dayjs('2026-05-01T00:00'));
    expect(result).toMatchObject({ kind: 'complete', startBz: { _id: 'apr' }, endBz: { _id: 'apr' } });
  });
});

describe('resolvePartial am Monatswechsel', () => {
  it('verlängert einen am Monatsende endenden Zeitraum nicht in den Folgemonat', () => {
    const result = resolvePartial(
      { kind: 'partial', startBz: april, endBz: undefined },
      dayjs('2026-04-30T23:00'),
      dayjs('2026-05-01T01:00'),
    );
    expect(result.updatedBz).toEqual(april);
    expect(result.newBzs).toEqual([{ Beginn: april.Ende, Ende: dayjs('2026-05-01T01:00').toISOString(), Pause: 0 }]);
  });

  it('verlängert einen am Monatsanfang beginnenden Zeitraum nicht in den Vormonat', () => {
    const result = resolvePartial(
      { kind: 'partial', startBz: undefined, endBz: mai },
      dayjs('2026-04-30T23:00'),
      dayjs('2026-05-01T01:00'),
    );
    expect(result.updatedBz).toEqual(mai);
    expect(result.newBzs).toEqual([{ Beginn: dayjs('2026-04-30T23:00').toISOString(), Ende: mai.Beginn, Pause: 0 }]);
  });
});

const f = (zeit: string | Date | dayjs.Dayjs) => dayjs(zeit).format('DD.MM. HH:mm');
const alsText = (zeilen: IDatenBZ[]) => zeilen.map(z => `${f(z.Beginn)}-${f(z.Ende)}`);

describe('zerlege', () => {
  it('schneidet an 08:00 und am Monatswechsel', () => {
    const teile = zerlege(dayjs('2026-03-31T07:00'), dayjs('2026-04-01T09:00'));
    expect(teile.map(([a, b]) => `${f(a)}-${f(b)}`)).toEqual([
      '31.03. 07:00-31.03. 08:00',
      '31.03. 08:00-01.04. 00:00',
      '01.04. 00:00-01.04. 08:00',
      '01.04. 08:00-01.04. 09:00',
    ]);
  });
});

describe('Einsatz über drei Zeiträume', () => {
  const maerz = bz('2026-03-31T16:00', '2026-04-01T00:00', 'maerz');
  const nacht = bz('2026-04-01T00:00', '2026-04-01T08:00', 'nacht');
  const tag = bz('2026-04-01T08:00', '2026-04-01T16:00', 'tag');
  const von = dayjs('2026-03-31T22:00');
  const bis = dayjs('2026-04-01T09:00');

  it('ist mit lückenloser Kette vollständig und nennt alle Zeiträume', () => {
    const result = classifyBzCoverage([tag, maerz, nacht], von, bis);
    expect(result).toMatchObject({ kind: 'complete', alle: [maerz, nacht, tag] });
  });

  it('legt nur den fehlenden mittleren Zeitraum an', () => {
    const result = classifyBzCoverage([maerz, tag], von, bis);
    if (result.kind !== 'gap') throw new Error(result.kind);

    const loesung = resolveGap(result.startBz, result.endBz);

    if (loesung.kind !== 'boundary') throw new Error(loesung.kind);
    expect(loesung.updatedStartBz).toBe(maerz);
    expect(loesung.updatedEndBz).toBe(tag);
    expect(alsText(loesung.newBzs)).toEqual(['01.04. 00:00-01.04. 08:00']);
  });

  it('legt hinter dem vorhandenen die beiden folgenden an', () => {
    const result = classifyBzCoverage([maerz], von, bis);
    if (result.kind !== 'partial') throw new Error(result.kind);

    const loesung = resolvePartial(result, von, bis);

    expect(loesung.updatedBz).toBe(maerz);
    expect(alsText(loesung.newBzs)).toEqual(['01.04. 00:00-01.04. 08:00', '01.04. 08:00-01.04. 09:00']);
  });
});

describe('08:00 am Rand eines Zeitraums', () => {
  const nachtBz = bz('2026-04-11T16:00', '2026-04-12T08:00', 'nacht');
  const tagBz = bz('2026-04-12T08:00', '2026-04-12T20:00', 'tag');

  it('verlängert einen um 08:00 endenden Zeitraum nicht', () => {
    const loesung = resolvePartial(
      { kind: 'partial', startBz: nachtBz, endBz: undefined },
      dayjs('2026-04-12T07:00'),
      dayjs('2026-04-12T09:00'),
    );
    expect(loesung.updatedBz).toBe(nachtBz);
    expect(alsText(loesung.newBzs)).toEqual(['12.04. 08:00-12.04. 09:00']);
  });

  it('zieht einen um 08:00 beginnenden Zeitraum nicht vor', () => {
    const loesung = resolvePartial(
      { kind: 'partial', startBz: undefined, endBz: tagBz },
      dayjs('2026-04-12T07:00'),
      dayjs('2026-04-12T09:00'),
    );
    expect(loesung.updatedBz).toBe(tagBz);
    expect(alsText(loesung.newBzs)).toEqual(['12.04. 07:00-12.04. 08:00']);
  });

  it.each([
    ['ab 08:00', '2026-04-12T08:00', '2026-04-12T10:00', '11.04. 16:00-12.04. 08:00', '12.04. 08:00-12.04. 20:00'],
    ['bis 08:00', '2026-04-12T06:00', '2026-04-12T08:00', '11.04. 16:00-12.04. 08:00', '12.04. 08:00-12.04. 20:00'],
  ])('verschmilzt eine Lücke %s nicht', (_name, endeErster, beginnZweiter, erster, zweiter) => {
    const loesung = resolveGap(bz('2026-04-11T16:00', endeErster, 'a'), bz(beginnZweiter, '2026-04-12T20:00', 'b'));
    if (loesung.kind !== 'boundary') throw new Error(loesung.kind);
    expect(alsText([loesung.updatedStartBz, loesung.updatedEndBz])).toEqual([erster, zweiter]);
    expect(loesung.newBzs).toEqual([]);
  });
});
