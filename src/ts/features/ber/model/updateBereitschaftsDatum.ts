import type { IVorgabenU, IVorgabenUvorgabenB } from '@/types';
import { resolveSchichtDay } from '@/shared/lib/schicht/resolveSchichtDay';
import { default as Storage } from '@/shared/lib/storage/Storage';
import dayjs from '@/shared/lib/date/configDayjs';
import { mergePerWeekdaySchicht } from '@/shared/lib/schicht/resolveSchichtDay';
import { resolveBzBis, resolveBzVon } from './resolveBereitschaftsGrenze';
import { resolveNachtDaten, resolveNachtZeiten } from './resolveNachtFenster';

/**
 * Leitet die Datums- und Zeitfelder des „Neue Bereitschaft"-Modals aus Startdatum und Vorgabe ab:
 * BZ-Grenzen (bAT/bET), Spät- (spaetAT/spaetET) und Nachtzeiten (nAT/nET) aus der Arbeitszeit des jeweiligen
 * Wochentags, Ende-/Nacht-Datumsfelder (bE/nA/nE) aus der Vorgabe.
 *
 * @param parentElement - Modal-Element mit den Feldern.
 * @param vorgabenB - Effektive Bereitschafts-Vorgabe (inkl. Schicht-Overrides).
 * @param datum - Startdatum der Bereitschaft.
 * @throws {Error} Wenn ein benötigtes Feld im Modal fehlt.
 */
export default function updateBereitschaftsDatum(
  parentElement: HTMLDivElement,
  vorgabenB: IVorgabenUvorgabenB,
  datum: dayjs.Dayjs,
): void {
  const vorgabenU = Storage.get<Partial<IVorgabenU>>('VorgabenU', { default: {} });
  const az = vorgabenU.Arbeitszeit;
  // Handbetrieb ("Datum & Zeiten manuell anpassen"): Datumsfelder (bE/nA/nE) nicht überschreiben.
  // Zeiten werden immer neu abgeleitet und dienen im Handbetrieb als Startwert.
  const eigen = parentElement.querySelector<HTMLInputElement>('#eigen')?.checked ?? false;
  const bAT = parentElement.querySelector<HTMLInputElement>('#bAT');
  const spaetCheckbox = parentElement.querySelector<HTMLInputElement>('#spaet');
  const bE = parentElement.querySelector<HTMLInputElement>('#bE');
  const bET = parentElement.querySelector<HTMLInputElement>('#bET');
  const nA = parentElement.querySelector<HTMLInputElement>('#nA');
  const nAT = parentElement.querySelector<HTMLInputElement>('#nAT');
  const nE = parentElement.querySelector<HTMLInputElement>('#nE');
  const nET = parentElement.querySelector<HTMLInputElement>('#nET');
  const spaetAT = parentElement.querySelector<HTMLInputElement>('#spaetAT');
  const spaetET = parentElement.querySelector<HTMLInputElement>('#spaetET');

  if (!bE || !bET || !nA || !nAT || !nE || !nET) throw new Error('Element not found');

  if (!eigen)
    bE.value = datum
      .isoWeekday(vorgabenB.endeB.tag === 0 ? 7 : vorgabenB.endeB.tag)
      .add(vorgabenB.endeB.Nwoche ? 7 : 0, 'd')
      .format('YYYY-MM-DD');

  const weekday = datum.isoWeekday();
  const spaetActive = spaetCheckbox?.checked ?? false;
  if (bAT) bAT.value = resolveBzVon(az, vorgabenB.schichtenOverrides, weekday, spaetActive);
  // Bis-Zeit aus dem aktuellen (ggf. manuell gesetzten) End-Datum ableiten.
  bET.value = resolveBzBis(az, vorgabenB.schichtenOverrides, dayjs(bE.value).isoWeekday());
  const spaetConfig = az?.spaet?.aktiv
    ? resolveSchichtDay(mergePerWeekdaySchicht(az.spaet, vorgabenB.schichtenOverrides?.spaet), weekday)
    : null;
  if (spaetAT) spaetAT.value = spaetConfig?.beginn ?? '';
  if (spaetET) spaetET.value = spaetConfig?.ende ?? '';

  // Ohne Handbetrieb folgen die Nacht-Tage der Vorgabe, sonst bleiben die eingetragenen.
  if (!eigen) {
    const nachtDaten = resolveNachtDaten(vorgabenB, datum);
    nA.value = nachtDaten.anfang.format('YYYY-MM-DD');
    nE.value = nachtDaten.ende.format('YYYY-MM-DD');
  }
  const nachtZeiten = resolveNachtZeiten(az, vorgabenB.schichtenOverrides, dayjs(nA.value), dayjs(nE.value));
  nAT.value = nachtZeiten.beginn;
  nET.value = nachtZeiten.ende;
}
