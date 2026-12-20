import type { IVorgabenGeld, IVorgabenGeldType, IVorgabenU } from '@/types';
import { splitOeInput } from '@/shared/lib/ressource/oeLevels';

/**
 * Geld-Vorgaben eines Monats: Monat 1 als Basis, darüber die Änderungen der Monate 2 bis `monat` in aufsteigender
 * Reihenfolge.
 *
 * @param vorgaben - Vorgaben je Monat (ab Monat 2 nur Änderungen).
 * @param monat - Monat (1-12).
 * @returns Zusammengeführte Vorgaben des Monats.
 */
export function vorgabenGeldImMonat(vorgaben: IVorgabenGeld, monat: number): IVorgabenGeldType {
  let ergebnis = vorgaben[1];
  const keys = Object.keys(vorgaben).map(Number);
  if (keys.length > 1 && monat > 1 && Math.max(...keys.filter(key => key <= monat)) > 1)
    for (let m = 2; m <= monat; m++) if (typeof vorgaben[m] !== 'undefined') ergebnis = { ...ergebnis, ...vorgaben[m] };
  return ergebnis;
}

/**
 * Basisdaten jedes PDFs (`VorgabenU`, `VorgabenGeld`, `Monat`, `Jahr`), unabhängig vom Formular; die Features ergänzen
 * ihre Nutzdaten (`baueDaten`). Gemeinsam für den Download und die Editor-Vorschau mit Benutzerdaten.
 *
 * @param vorgabenU - Persönliche Vorgaben des Benutzers.
 * @param vorgabenGeld - Geld-Vorgaben des Monats.
 * @param monat - Exportmonat (1-12).
 * @param jahr - Exportjahr.
 * @returns Basisdaten in der Form der Vorlagen-Pipeline (`Daten`).
 */
export function baueBasisDaten(
  vorgabenU: IVorgabenU,
  vorgabenGeld: IVorgabenGeldType,
  monat: number,
  jahr: number,
): Record<string, unknown> {
  // `Pers.OE` ist im Profil ein Freitextfeld (`"V.IW-MI-N-KSL-IL 03"`), die PDF-Vorlagen-Pipeline
  // (`datenKatalog.ts`/`wert.ts`, `FORMAT.oe`) erwartet ein Ebenen-Array.
  const pers = { ...vorgabenU.Pers, OE: splitOeInput(vorgabenU.Pers.OE) };
  return {
    // `Name` ist kein Profil-Feld (`IPers`), sondern nur Druckkomfort und wird hier zusammengesetzt.
    VorgabenU: {
      Pers: { ...pers, Name: `${pers.Nachname}, ${pers.Vorname}` },
      Fahrzeit: vorgabenU.Fahrzeit,
    },
    VorgabenGeld: vorgabenGeld,
    Monat: monat,
    Jahr: jahr,
  };
}
