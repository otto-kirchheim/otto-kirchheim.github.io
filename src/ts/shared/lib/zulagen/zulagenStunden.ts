/**
 * Vergütete Stunden einer Minuten-Zulage (Regel der Vorlage): bis einschließlich 30 Minuten über der vollen Stunde
 * wird abgerundet, ab 31 Minuten auf die nächste volle Stunde. Gerundet wird je Zulage je Monat.
 *
 * @param minuten - Monatssumme der Minuten einer Zulage.
 * @returns Volle Stunden.
 */
export default function zulagenStunden(minuten: number): number {
  return Math.max(0, Math.ceil((minuten - 30) / 60));
}
