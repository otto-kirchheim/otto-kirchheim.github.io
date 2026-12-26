import type { Feld, Spalte, TabellenDef } from '@otto-kirchheim/nebengeld-shared';
import type { Armed } from './feldPanelTypen';

/**
 * Zwei `Armed`-Markierungen sind gleich, wenn sie Bereich und bereichsspezifische Kennung
 * (Feld-Key bzw. Tabelle[+Index]) teilen.
 *
 * @param a - Aktuelle Markierung oder `null` (nichts scharf geschaltet).
 * @param b - Markierung, mit der verglichen wird.
 * @returns `true` bei gleicher Markierung; bei `a === null` immer `false`. Bei `signaturBild` genügt gleicher Bereich.
 */
export function istGleich(a: Armed | null, b: Armed): boolean {
  if (!a || a.bereich !== b.bereich) return false;
  if (a.bereich === 'feld') return a.key === (b as { key: string }).key;
  if (a.bereich === 'spalte' || a.bereich === 'sonderzeile')
    return a.tabelle === (b as { tabelle: string }).tabelle && a.index === (b as { index: number }).index;
  if (a.bereich === 'tabelle' || a.bereich === 'letzteZeile') return a.tabelle === (b as { tabelle: string }).tabelle;
  return true;
}

/**
 * Nächster freier Feld-Key ab `basis`: `basis` selbst, sonst `basis2`, `basis3`, ...
 *
 * @param felder - Bereits vergebene Felder der Seite, nach Key.
 * @param basis - Gewünschter Key.
 * @returns Ein in `felder` noch nicht vorhandener Key.
 */
export function naechsterFreierSchluessel(felder: Record<string, Feld>, basis: string): string {
  let key = basis;
  for (let i = 2; felder[key]; i++) key = `${basis}${i}`;
  return key;
}

/** Schlüssel-Basis des Namensfelds unter der Unterschrift (`unterschriftsname`, `unterschriftsname2`, ...). */
export const UNTERSCHRIFTSNAME_BASIS = 'unterschriftsname';

const UNTERSCHRIFTSNAME_KEY = new RegExp(`^${UNTERSCHRIFTSNAME_BASIS}\\d*$`);

/**
 * Sucht die Felder der Signatur-Sektion einer Seite. Beide tragen `nurBeiSignatur`; das Namensfeld erkennt man am
 * Schlüssel (`UNTERSCHRIFTSNAME_BASIS`), das Datum ist das übrige `nurBeiSignatur`-Feld. So braucht es kein eigenes
 * Typ-Feld (das Typsystem ist an drei Stellen gespiegelt).
 *
 * @param felder - Felder der Seite, nach Schlüssel.
 * @returns Je Eintrag `[Schlüssel, Feld]`, `undefined` wenn nicht vorhanden; jeweils der erste Treffer.
 */
export function findeSignaturFelder(felder: Record<string, Feld>): {
  datum?: [string, Feld];
  name?: [string, Feld];
} {
  const eintraege = Object.entries(felder);
  return {
    datum: eintraege.find(([key, f]) => f.nurBeiSignatur && !UNTERSCHRIFTSNAME_KEY.test(key)),
    name: eintraege.find(([key, f]) => f.nurBeiSignatur && UNTERSCHRIFTSNAME_KEY.test(key)),
  };
}

/**
 * Setzt gelöschte oder verschobene Spalten und zieht die Spaltennummern der Sonderzeilen mit; Zellen gelöschter
 * Spalten fallen weg.
 *
 * @param tabelle - Tabelle vor der Änderung.
 * @param spalten - Neue Spaltenliste aus denselben Objekten wie `tabelle.spalten`.
 * @returns Die geänderte Tabelle.
 */
export function mitSpaltenfolge(tabelle: TabellenDef, spalten: Spalte[]): TabellenDef {
  if (!tabelle.sonderzeilen) return { ...tabelle, spalten };
  const sonderzeilen = Object.fromEntries(
    Object.entries(tabelle.sonderzeilen).map(([name, zeile]) => [
      name,
      {
        ...zeile,
        zellen: zeile.zellen.flatMap(zelle => {
          const spaltenIndex = spalten.indexOf(tabelle.spalten[zelle.spaltenIndex]!);
          return spaltenIndex < 0 ? [] : [{ ...zelle, spaltenIndex }];
        }),
      },
    ]),
  );
  return { ...tabelle, spalten, sonderzeilen };
}
