import type { Dayjs } from 'dayjs';
import dayjs from '@/shared/lib/date/configDayjs';
import { B_WECHSEL_MINUTE, B_WECHSEL_STUNDE } from './constants';

// Kein Bereitschaftszeitraum reicht über eine Grenze: die Wechselzeit (08:00) und den Monatsbeginn.

/**
 * @param zeit - Zeitpunkt.
 * @returns Frühester Grenzzeitpunkt strikt nach `zeit`.
 */
function naechsteGrenze(zeit: Dayjs): Dayjs {
  let wechsel = zeit.startOf('day').hour(B_WECHSEL_STUNDE).minute(B_WECHSEL_MINUTE);
  if (!wechsel.isAfter(zeit))
    wechsel = zeit.add(1, 'day').startOf('day').hour(B_WECHSEL_STUNDE).minute(B_WECHSEL_MINUTE);
  const monat = zeit.startOf('month').add(1, 'month');
  return monat.isBefore(wechsel) ? monat : wechsel;
}

/**
 * @param zeit - Zeitpunkt.
 * @returns `true`, wenn `zeit` selbst eine Grenze ist.
 */
export function istGrenze(zeit: Dayjs): boolean {
  return naechsteGrenze(dayjs(zeit).subtract(1, 'millisecond')).isSame(zeit);
}

/**
 * Teilt einen Bereich an jeder Grenze, die strikt darin liegt.
 *
 * @param von - Beginn.
 * @param bis - Ende.
 * @returns Lückenlose Teile als `[von, bis]`; ohne Grenze (auch bei leerem Bereich) nur der Bereich selbst.
 */
export function zerlege(von: Dayjs, bis: Dayjs): [Dayjs, Dayjs][] {
  const teile: [Dayjs, Dayjs][] = [];
  let beginn = von;
  for (let grenze = naechsteGrenze(beginn); grenze.isBefore(bis); grenze = naechsteGrenze(beginn)) {
    teile.push([beginn, grenze]);
    beginn = grenze;
  }
  teile.push([beginn, bis]);
  return teile;
}
