import type { Dayjs } from 'dayjs';

/**
 * Setzt eine Uhrzeit auf einen Kalendertag (Ortszeit).
 *
 * @param tag - Kalendertag.
 * @param uhrzeit - `HH:mm`.
 * @returns Zeitpunkt.
 */
export function uhrzeitAm(tag: Dayjs, uhrzeit: string): Dayjs {
  const [stunde, minute] = uhrzeit.split(':').map(Number);
  return tag.hour(stunde).minute(minute).second(0).millisecond(0);
}

/**
 * Tatsächlich vergangene Minuten zwischen zwei Uhrzeiten ab einem Kalendertag. Anders als die reine
 * Uhrzeit-Differenz zählt die Zeitumstellung mit (01:30–03:30: im Herbst 3 h, im Frühjahr 1 h).
 *
 * @param tag - Kalendertag des Beginns.
 * @param von - Beginn `HH:mm`.
 * @param bis - Ende `HH:mm`; liegt es vor `von`, gilt der Folgetag.
 * @returns Dauer in Minuten; `0` bei gleichen Uhrzeiten.
 */
export default function realeDauer(tag: Dayjs, von: string, bis: string): number {
  const beginn = uhrzeitAm(tag, von);
  let ende = uhrzeitAm(tag, bis);
  if (ende.isBefore(beginn)) ende = uhrzeitAm(tag.add(1, 'day'), bis);
  return ende.diff(beginn, 'minute');
}
