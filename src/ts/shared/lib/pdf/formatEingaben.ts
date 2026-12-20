import { findeFormatPlatzhalter, pruefeFormat } from '@otto-kirchheim/nebengeld-shared';
import type { Daten, Feld, SonderZeileZelle, Spalte, Zeile } from '@otto-kirchheim/nebengeld-shared';
import { berechneZeile } from './aggregatoren';
import { get } from './get';
import type { Kontext } from './wert';
import { berechneAggregation, sonderZeileZelleRoh } from './wert';

/** Ein Rohwert samt Format, so wie der Renderer ihn formatiert (Grundlage des Abgleichs im Editor). */
export interface FormatEingabe {
  /** Rohwert aus den Nutzdaten (vor dem Format). */
  roh: unknown;
  /** Gültiges Format-Muster. */
  format: string;
  /** Bezeichnung der Quelle (Datenpfad), wenn mehrere Eingaben zu einem Feld gehören. */
  quelle?: string;
}

/**
 * Alle Rohwert/Format-Paare eines Feldes: direkter Wert, jede Quelle einer Verkettung, die Aggregation oder jeder
 * `{Pfad:Format}`-Platzhalter eines Textes. Felder mit Bedingung, Listenkopf oder ohne Format liefern nichts.
 *
 * @param feld - Feld der Konfiguration.
 * @param key - Datenpfad des Feldes (bei Direktwert).
 * @param daten - Nutzdaten der Vorschau.
 * @param kontext - Renderer-Kontext der Vorschau (für Aggregationen).
 * @returns Paare in Anzeigereihenfolge; leer ohne Format.
 */
export function feldFormatEingaben(feld: Feld, key: string, daten: Daten, kontext: Kontext): FormatEingabe[] {
  if (feld.listenKopf || feld.wenn) return [];
  if (feld.text !== undefined) {
    return findeFormatPlatzhalter(feld.text)
      .filter(p => p.pfad !== 'heute' && !pruefeFormat(p.format).fehler)
      .map(p => ({ roh: get(daten, p.pfad), format: p.format, quelle: p.pfad }));
  }
  const format = feld.format;
  if (!format || pruefeFormat(format).fehler) return [];
  if (feld.quellen) return feld.quellen.map(pfad => ({ roh: get(daten, pfad), format, quelle: pfad }));
  if (feld.berechnet) {
    try {
      return [{ roh: berechneAggregation(feld.berechnet, daten, kontext), format }];
    } catch {
      return [];
    }
  }
  return [{ roh: get(daten, key), format }];
}

/**
 * Das Rohwert/Format-Paar einer Spalte (Wert der Beispielzeile bzw. Ergebnis der Zeilenrechnung). Spalten mit
 * Bedingung, Listenplatz oder ohne Format liefern nichts.
 *
 * @param spalte - Spalte der Konfiguration.
 * @param zeile - Zeile der Vorschau.
 * @returns Höchstens ein Paar.
 */
export function spalteFormatEingaben(spalte: Spalte, zeile: Zeile): FormatEingabe[] {
  if (spalte.wenn || spalte.listenPlatz) return [];
  const format = spalte.format;
  if (!format || pruefeFormat(format).fehler) return [];
  if (spalte.berechnet) {
    try {
      return [{ roh: berechneZeile(spalte.berechnet, zeile), format }];
    } catch {
      return [];
    }
  }
  return [{ roh: zeile[spalte.key], format }];
}

/**
 * Das Rohwert/Format-Paar einer Sonderzeilen-Zelle (Summe, Zählung, Zulagensumme). Überschriften und unbelegte Plätze
 * haben keinen Rohwert und liefern nichts.
 *
 * @param zelle - Zelle der Sonderzeile.
 * @param spalte - Spalte, zu der die Zelle gehört.
 * @param tabelleName - Key der Tabelle.
 * @param rows - Zeilen der Sonderzeile.
 * @param daten - Nutzdaten der Vorschau.
 * @param kontext - Renderer-Kontext der Vorschau.
 * @returns Höchstens ein Paar.
 */
export function sonderZeileFormatEingaben(
  zelle: SonderZeileZelle,
  spalte: Spalte,
  tabelleName: string,
  rows: Zeile[],
  daten: Daten,
  kontext: Kontext,
): FormatEingabe[] {
  const format = zelle.format ?? spalte.format;
  if (!format || pruefeFormat(format).fehler) return [];
  const roh = sonderZeileZelleRoh(zelle, spalte, tabelleName, rows, daten, kontext);
  return roh === undefined ? [] : [{ roh, format }];
}
