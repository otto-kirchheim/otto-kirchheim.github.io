import type { IVorgabenU, IVorgabenUvorgabenB } from '@/types';
import { resolveSchichtDay } from '@/shared/lib/schicht/resolveSchichtDay';
import { default as Storage } from '@/shared/lib/storage/Storage';
import dayjs from '@/shared/lib/date/configDayjs';
import hideBereitschaftsNachtfelder from './hideBereitschaftsNachtfelder';
import { mergePerWeekdaySchicht } from '@/shared/lib/schicht/resolveSchichtDay';
import { resolveBzBis, resolveBzVon } from './resolveBereitschaftsGrenze';
import { resolveNachtDaten, resolveNachtZeiten } from './resolveNachtFenster';

/**
 * Füllt die Felder des Bereitschaft-Modals aus einer Vorgabe: Beginn/Ende, Nacht-/Spät-/Sonder-Auswahl und die Uhrzeiten aus der Arbeitszeit
 * (Nacht-Tage aus der Vorgabe, Nachtzeiten aus der Arbeitszeit mit Wechselzeit als Rückfall). Blendet zuletzt die Nachtfelder passend ein/aus.
 *
 * @param parentElement - Modal-Wurzel mit den Feldern `#bA`, `#bAT`, `#bE`, `#bET`, `#nacht`, `#nA`, `#nAT`, `#nE`, `#nET` (Pflicht) und optional `#spaet*`, `#sonder*`.
 * @param vorgabenB - Gewählte Bereitschaftsvorgabe; Tage: 0 = Sonntag, `Nwoche` verschiebt um eine Woche.
 * @param datum - Bezugstag, von dem aus die Wochentage aufgelöst werden; Standard: Wert von `#bA`.
 * @throws {Error} Wenn kein Datum vorliegt oder ein Pflichtfeld fehlt.
 */
export default function applyBereitschaftsVorgabe(
  parentElement: HTMLDivElement,
  vorgabenB: IVorgabenUvorgabenB,
  datum = dayjs(parentElement.querySelector<HTMLInputElement>('#bA')?.value),
): void {
  if (!datum) throw new Error('Datum nicht gefunden');
  const vorgabenU = Storage.get<Partial<IVorgabenU>>('VorgabenU', { default: {} });
  const az = vorgabenU.Arbeitszeit;

  const bAInput = parentElement.querySelector<HTMLInputElement>('#bA');
  const bATInput = parentElement.querySelector<HTMLInputElement>('#bAT');
  const bEInput = parentElement.querySelector<HTMLInputElement>('#bE');
  const bETInput = parentElement.querySelector<HTMLInputElement>('#bET');
  const nachtInput = parentElement.querySelector<HTMLInputElement>('#nacht');
  const nAInput = parentElement.querySelector<HTMLInputElement>('#nA');
  const nATInput = parentElement.querySelector<HTMLInputElement>('#nAT');
  const nEInput = parentElement.querySelector<HTMLInputElement>('#nE');
  const nETInput = parentElement.querySelector<HTMLInputElement>('#nET');
  const spaetATInput = parentElement.querySelector<HTMLInputElement>('#spaetAT');
  const spaetETInput = parentElement.querySelector<HTMLInputElement>('#spaetET');
  const sonderInput = parentElement.querySelector<HTMLInputElement>('#sonder');
  const sonderVonInput = parentElement.querySelector<HTMLInputElement>('#sonderVon');
  const sonderBisInput = parentElement.querySelector<HTMLInputElement>('#sonderBis');

  if (!bAInput || !bATInput || !bEInput || !bETInput || !nachtInput || !nAInput || !nATInput || !nEInput || !nETInput)
    throw new Error('Input Element nicht gefunden');

  bAInput.value = datum.isoWeekday(vorgabenB.beginnB.tag === 0 ? 7 : vorgabenB.beginnB.tag).format('YYYY-MM-DD');
  bEInput.value = datum
    .isoWeekday(vorgabenB.endeB.tag === 0 ? 7 : vorgabenB.endeB.tag)
    .add(vorgabenB.endeB.Nwoche ? 7 : 0, 'd')
    .format('YYYY-MM-DD');
  nachtInput.checked = vorgabenB.schichten ? vorgabenB.schichten.includes('nacht') : vorgabenB.nacht;
  const spaetInput = parentElement.querySelector<HTMLInputElement>('#spaet');
  if (spaetInput) spaetInput.checked = vorgabenB.schichten?.includes('spaet') ?? false;
  if (sonderInput) sonderInput.checked = vorgabenB.schichten?.includes('sonder') ?? false;
  if (sonderVonInput) sonderVonInput.value = datum.format('YYYY-MM-DD');
  if (sonderBisInput) sonderBisInput.value = datum.format('YYYY-MM-DD');

  const weekday = datum.isoWeekday();
  const spaetActive = spaetInput?.checked ?? false;
  bATInput.value = resolveBzVon(az, vorgabenB.schichtenOverrides, weekday, spaetActive);
  bETInput.value = resolveBzBis(az, vorgabenB.schichtenOverrides, dayjs(bEInput.value).isoWeekday());
  const spaetConfig = az?.spaet?.aktiv
    ? resolveSchichtDay(mergePerWeekdaySchicht(az.spaet, vorgabenB.schichtenOverrides?.spaet), weekday)
    : null;
  if (spaetATInput) spaetATInput.value = spaetConfig?.beginn ?? '';
  if (spaetETInput) spaetETInput.value = spaetConfig?.ende ?? '';

  const nachtDaten = resolveNachtDaten(vorgabenB, dayjs(bAInput.value));
  const nachtZeiten = resolveNachtZeiten(az, vorgabenB.schichtenOverrides, nachtDaten.anfang, nachtDaten.ende);
  nAInput.value = nachtDaten.anfang.format('YYYY-MM-DD');
  nATInput.value = nachtZeiten.beginn;
  nEInput.value = nachtDaten.ende.format('YYYY-MM-DD');
  nETInput.value = nachtZeiten.ende;

  hideBereitschaftsNachtfelder(parentElement);
}
