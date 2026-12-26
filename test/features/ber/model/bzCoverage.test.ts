import { describe, expect, it } from 'bun:test';
import { classifyBzCoverage, resolvePartial } from '@/features/ber/model/bzCoverage';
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
    expect(result.newBz).toEqual({ Beginn: april.Ende, Ende: dayjs('2026-05-01T01:00').toISOString(), Pause: 0 });
  });

  it('verlängert einen am Monatsanfang beginnenden Zeitraum nicht in den Vormonat', () => {
    const result = resolvePartial(
      { kind: 'partial', startBz: undefined, endBz: mai },
      dayjs('2026-04-30T23:00'),
      dayjs('2026-05-01T01:00'),
    );
    expect(result.updatedBz).toEqual(mai);
    expect(result.newBz).toEqual({ Beginn: dayjs('2026-04-30T23:00').toISOString(), Ende: mai.Beginn, Pause: 0 });
  });
});
