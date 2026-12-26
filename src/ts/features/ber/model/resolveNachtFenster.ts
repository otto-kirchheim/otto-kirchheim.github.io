import type { IVorgabenUaZ, IVorgabenUvorgabenB } from '@/types';
import { mergePerWeekdaySchicht, resolveSchichtDay } from '@/shared/lib/schicht/resolveSchichtDay';
import type dayjs from '@/shared/lib/date/configDayjs';
import { B_WECHSEL_ZEIT } from './constants';

/**
 * Erster und letzter Tag des Nachtzeitraums laut Vorgabe (`beginnN`/`endeN`), bezogen auf die Woche des Startdatums.
 *
 * Ein Nachtbeginn am Sonntag liegt immer in der ersten Woche: Alte Profile und die Vorlagen speichern „Sonntag nach
 * Bereitschaftsbeginn“ mit `Nwoche: true`, und ein Sonntag der zweiten Woche hätte kein gültiges Ende mehr.
 *
 * @param vorgabenB - Gewählte Bereitschaftsvorgabe; Sonntag = 0 (Altdaten) oder 7.
 * @param start - Startdatum der Bereitschaft.
 * @returns `anfang` (nie vor `start`, sonst ließe sich ein späterer Start nicht anlegen) und `ende`.
 */
export function resolveNachtDaten(
  vorgabenB: IVorgabenUvorgabenB,
  start: dayjs.Dayjs,
): { anfang: dayjs.Dayjs; ende: dayjs.Dayjs } {
  const { beginnN, endeN } = vorgabenB;
  const sonntagsBeginn = beginnN.tag === 0 || beginnN.tag === 7;

  const anfang = start.isoWeekday(beginnN.tag || 7).add(beginnN.Nwoche && !sonntagsBeginn ? 7 : 0, 'd');
  const ende = start.isoWeekday(endeN.tag || 7).add(endeN.Nwoche ? 7 : 0, 'd');

  return { anfang: anfang.isBefore(start, 'day') ? start : anfang, ende };
}

/**
 * Uhrzeiten des Nachtzeitraums aus der Arbeitszeit Nacht: Beginn vom Wochentag der ersten, Ende vom Wochentag der
 * letzten Nacht. An arbeitsfreien Tagen gilt die Standardzeit, ohne aktive Nacht die Wechselzeit.
 *
 * @param az - Arbeitszeit-Vorgabe.
 * @param overrides - Schicht-Overrides der Bereitschaftsvorgabe.
 * @param anfang - Erster Tag des Nachtzeitraums.
 * @param ende - Tag, an dem die letzte Nacht endet.
 * @returns `beginn` und `ende` ("HH:mm").
 */
export function resolveNachtZeiten(
  az: IVorgabenUaZ | undefined,
  overrides: IVorgabenUvorgabenB['schichtenOverrides'],
  anfang: dayjs.Dayjs,
  ende: dayjs.Dayjs,
): { beginn: string; ende: string } {
  if (!az?.nacht?.aktiv) return { beginn: B_WECHSEL_ZEIT, ende: B_WECHSEL_ZEIT };

  const nacht = mergePerWeekdaySchicht(az.nacht, overrides?.nacht);
  const letzteNacht = ende.isAfter(anfang, 'day') ? ende.subtract(1, 'day') : anfang;

  return {
    beginn: (resolveSchichtDay(nacht, anfang.isoWeekday()) ?? nacht.default).beginn,
    ende: (resolveSchichtDay(nacht, letzteNacht.isoWeekday()) ?? nacht.default).ende,
  };
}
