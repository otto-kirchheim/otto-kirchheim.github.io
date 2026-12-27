/**
 * Rundet wie Excel: Werte genau auf der Hälfte gehen vom Nullpunkt weg (`-0,5` → `-1`), `Math.round` ginge nach oben.
 *
 * @param wert - Zu rundende Zahl.
 * @returns Ganze Zahl, nie `-0`.
 */
export default function rundeKaufmaennisch(wert: number): number {
  return Math.sign(wert) * Math.round(Math.abs(wert)) || 0;
}
