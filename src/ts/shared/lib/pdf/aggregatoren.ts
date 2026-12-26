import type { Bedingung, OpName, Zeile, ZeilenBerechnet, ZeilenOpName } from '@otto-kirchheim/nebengeld-shared';
import dayjs from '@/shared/lib/date/configDayjs';

type Aggregator = (rows: Zeile[], feld?: string) => number;

/**
 * Zahlwert eines Zellinhalts. `"HH:mm"` wird als Minuten gelesen, alles andere über `Number` --
 * sonst wäre `Number("02:30")` NaN und jede Summe über eine Dauer-Spalte still 0.
 *
 * @param value - Zellinhalt (Zahl, `"HH:mm"`, String, leer).
 * @returns Zahlwert bzw. Minuten; `0` bei Unlesbarem.
 */
export function alsZahl(value: unknown): number {
  if (NUR_UHRZEIT.test(String(value ?? ''))) return alsMinuten(value);
  return Number(value) || 0;
}

/**
 * Summe der `wert`-Felder aller Listen-Einträge (z.B. EZ: `Zulagen`) über mehrere Zeilen, gefiltert auf
 * EINEN Schlüssel (`Berechnet.liste`). Zeilen ohne die Liste oder mit Nicht-Array tragen 0 bei.
 *
 * @param rows - Zeilen der Tabelle.
 * @param liste - Listenfeld (`quelle`), Code-Feld (`schluessel`), Wertfeld (`wert`) und der gesuchte `code`.
 * @returns Summe der `wert`-Felder aller Einträge mit diesem Code.
 */
export function summeUeberListe(
  rows: Zeile[],
  liste: { quelle: string; schluessel: string; wert: string; code: string },
): number {
  return rows.reduce((summe, zeile) => {
    const eintraege = zeile[liste.quelle];
    if (!Array.isArray(eintraege)) return summe;
    const treffer = eintraege.filter((e): e is Zeile => (e as Zeile)[liste.schluessel] === liste.code);
    return summe + treffer.reduce((s, e) => s + alsZahl(e[liste.wert]), 0);
  }, 0);
}

/**
 * Rohe Gesamtsumme ALLER Einträge einer Listen-Gruppe, unabhängig vom Code (Gegenstück zu
 * `summeUeberListe()`) -- `Berechnet.liste` ohne `index` bei `art: 'summe'`. Mischt Minuten und
 * Stückzahlen, falls die Gruppe beide enthält (Sache der Konfiguration).
 *
 * @param rows - Zeilen der Tabelle.
 * @param gruppe - Listenfeld (`quelle`) und Wertfeld (`wert`).
 * @returns Summe der `wert`-Felder aller Einträge.
 */
export function summeGruppe(rows: Zeile[], gruppe: { quelle: string; wert: string }): number {
  return rows.reduce((summe, zeile) => {
    const eintraege = zeile[gruppe.quelle];
    if (!Array.isArray(eintraege)) return summe;
    return summe + eintraege.reduce((s, e) => s + alsZahl((e as Zeile)[gruppe.wert]), 0);
  }, 0);
}

/**
 * Aggregationen über mehrere Zeilen (Kopf-/Fuß-Summen), je `OpName`.
 */
export const OPS: Record<OpName, Aggregator> = {
  /**
   * Summe eines Zeilenfeldes.
   *
   * @param rows - Zeilen der Tabelle.
   * @param feld - Zeilenfeld.
   * @returns Summe des Feldes (Dauern als Minuten).
   */
  summe: (rows, feld) => rows.reduce((s, r) => s + alsZahl(r[feld!]), 0),
  /**
   * Anzahl der Zeilen.
   *
   * @param rows - Zeilen der Tabelle.
   * @returns Anzahl der Zeilen.
   */
  anzahl: rows => rows.length,
  /**
   * Größter Wert eines Zeilenfeldes.
   *
   * @param rows - Zeilen der Tabelle.
   * @param feld - Zeilenfeld.
   * @returns Größter Wert, mindestens `0`.
   */
  max: (rows, feld) => Math.max(0, ...rows.map(r => alsZahl(r[feld!]))),
  /**
   * Jüngster Datumswert in `feld` als Zeitstempel in ms, `0` ohne lesbare Werte. Eine Zahl statt
   * Datums-String, damit jedes Datumsmuster greift; `max` taugt nicht (`Number("2026-03-15")`
   * ist `NaN`).
   *
   * @param rows - Zeilen der Tabelle.
   * @param feld - Datumsfeld.
   * @returns Zeitstempel in ms des jüngsten Datums, `0` ohne lesbare Werte.
   */
  letztesDatum: (rows, feld) => Math.max(0, ...rows.map(r => alsDatum(r[feld!])?.getTime() ?? 0)),
};

const TAG_MS = 24 * 60 * 60 * 1000;

/**
 * Wendet `Berechnet.maxTage` auf ein `letztesDatum` an: liegt der jüngste Eintrag höchstens `maxTage`
 * zurück, gilt er, sonst `heute`. Ohne `maxTage` bleibt es beim Eintrag. Ein Eintrag in der Zukunft
 * zählt als aktuell.
 *
 * @param letztes - Zeitstempel in ms aus `letztesDatum` (`0` = keiner).
 * @param maxTage - Frist in Tagen, `undefined` = keine.
 * @param heute - Erzeugungszeitpunkt (Rückfallwert).
 * @returns Zeitstempel in ms: `letztes` oder `heute`.
 */
export function datumMitFrist(letztes: number, maxTage: number | undefined, heute: Date): number {
  if (maxTage === undefined) return letztes;
  if (letztes === 0) return heute.getTime();
  return heute.getTime() - letztes <= maxTage * TAG_MS ? letztes : heute.getTime();
}

/**
 * Liest `"HH:mm"` oder einen ISO-Zeitstempel als Minuten seit Mitternacht (Basis für `zeitdifferenz`).
 *
 * @param value - `"HH:mm"`, ISO-Zeitstempel oder leer.
 * @returns Minuten seit Mitternacht; `0` bei Unlesbarem.
 */
export function alsMinuten(value: unknown): number {
  const treffer = /^(\d{1,2}):(\d{2})/.exec(String(value ?? ''));
  if (treffer) return Number(treffer[1]) * 60 + Number(treffer[2]);
  const d = dayjs((value ?? null) as string | null);
  return d.isValid() ? d.hour() * 60 + d.minute() : 0;
}

/**
 * Liest einen Zeitstempel als absolute Minuten (Basis für `zeitspanne`). Anders als `alsMinuten` bleibt
 * der Tag erhalten; reine `"HH:mm"`-Werte fallen auf `alsMinuten` zurück.
 *
 * @param value - Zeitstempel oder `"HH:mm"`.
 * @returns Absolute Minuten seit Epoche; `0` bei Unlesbarem.
 */
export function alsZeitstempelMinuten(value: unknown): number {
  if (NUR_UHRZEIT.test(String(value ?? ''))) return alsMinuten(value);
  const d = new Date(value as string);
  return Number.isNaN(d.getTime()) ? 0 : Math.round(d.getTime() / 60_000);
}

/** Erkennt nur ECHTE ISO-Zeitstempel (wie `toISOString()` sie liefert), keine Kalenderformate. */
const ISO_ZEITSTEMPEL = /^\d{4}-\d{2}-\d{2}/;

/**
 * Zahlwert für `Bedingung.bereich`-Vergleiche ohne Annahme über den Feldtyp: Zahl bleibt Zahl (anders
 * als `alsZeitstempelMinuten`), `"HH:mm"` wird zu Minuten, ISO- und deutsche Datumswerte zu Minuten seit
 * Epoche,
 * alles andere über `Number`. Zeilenwert und `von`/`bis` laufen durch dieselbe Funktion. Kein
 * `new Date()` auf jeden String: dessen Nicht-ISO-Fallback liest `"12.5"` als 5. Dezember.
 *
 * @param value - Zeilenwert oder Bereichsgrenze (`von`/`bis`).
 * @returns Vergleichbare Zahl; `0` bei Unlesbarem.
 */
export function alsVergleichswert(value: unknown): number {
  if (typeof value === 'number') return value;
  const s = String(value ?? '');
  if (NUR_UHRZEIT.test(s)) return alsMinuten(value);
  if (ISO_ZEITSTEMPEL.test(s) || DEUTSCHES_DATUM.test(s)) {
    const d = alsDatum(value);
    if (d) return Math.round(d.getTime() / 60_000);
  }
  return Number(value) || 0;
}

/**
 * Subtrahiert alle Operanden vom ersten.
 *
 * @param werte - Operanden; der erste ist der Minuend.
 * @returns `erster − alle folgenden`; `0` ohne Operanden.
 */
const differenz = (werte: number[]): number =>
  werte.length === 0 ? 0 : werte.slice(1).reduce((a, b) => a - b, werte[0]!);

/** Rechnet über die Operanden EINER Datenzeile (berechnete Spalten), nicht über mehrere Zeilen. */
export const ZEILEN_OPS: Record<ZeilenOpName, (werte: number[]) => number> = {
  /**
   * Produkt aller Operanden.
   *
   * @param werte - Operanden.
   * @returns Produkt; `1` ohne Operanden.
   */
  produkt: werte => werte.reduce((a, b) => a * b, 1),
  /**
   * Summe aller Operanden.
   *
   * @param werte - Operanden.
   * @returns Summe; `0` ohne Operanden.
   */
  summe: werte => werte.reduce((a, b) => a + b, 0),
  differenz,
  /**
   * Dividiert den ersten Operanden nacheinander durch alle folgenden.
   *
   * @param werte - Operanden; der erste ist der Dividend.
   * @returns `erster / alle folgenden`; ein Divisor `0` ergibt `0`, ohne Operanden `0`.
   */
  quotient: werte => (werte.length === 0 ? 0 : werte.slice(1).reduce((a, b) => (b === 0 ? 0 : a / b), werte[0]!)),
  /**
   * Operanden kommen bereits als Minuten an (siehe `alsMinuten`); über Mitternacht wird ergänzt.
   *
   * @param werte - Operanden in Minuten (`erster − folgende`).
   * @returns Differenz in Minuten, bei negativem Ergebnis um 24h ergänzt.
   */
  zeitdifferenz: werte => {
    const d = differenz(werte);
    return d < 0 ? d + 24 * 60 : d;
  },
  /** Zeitstempel-Differenz in Minuten, darf über Tage laufen — keine Mitternachts-Korrektur. */
  zeitspanne: differenz,
};

/**
 * Wandelt die Blatt-Operanden eines Operators in Zahlen — Zeit-Ops brauchen eigene Parser.
 *
 * @param op - Zeilen-Operator.
 * @returns Parser, der einen Blatt-Operanden in eine Zahl wandelt.
 */
function leseOperand(op: ZeilenOpName): (value: unknown) => number {
  if (op === 'zeitdifferenz') return alsMinuten;
  if (op === 'zeitspanne') return alsZeitstempelMinuten;
  // `alsZahl` statt `Number`, damit auch hier eine gespeicherte Dauer wie `"02:30"` mitrechnet.
  return alsZahl;
}

/**
 * Wertet eine Zeilenrechnung gegen EINE Datenzeile aus. Operanden dürfen selbst Rechnungen sein
 * (Ende − Beginn + Pause), ohne implizite Vorrangregel. Verschachtelte Knoten liefern Zahlen
 * (Zeit-Ops immer Minuten).
 *
 * @param b - Rechnung mit Operator und Operanden (Feldname, Zahl oder Unterrechnung).
 * @param zeile - Datenzeile, aus der die Feldnamen gelesen werden.
 * @returns Ergebnis; fehlende Feldwerte zählen als `0`.
 */
export function berechneZeile(b: ZeilenBerechnet, zeile: Zeile): number {
  const lies = leseOperand(b.op);
  const werte = b.operanden.map(operand => {
    if (typeof operand === 'number') return operand;
    if (typeof operand === 'string') return lies(zeile[operand]) || 0;
    return berechneZeile(operand, zeile);
  });
  return ZEILEN_OPS[b.op](werte);
}

/**
 * Werte-Liste einer Bedingung bzw. eines Tabellenfilters. Der Editor speichert eingetippte Werte als Text, Felder wie
 * `PrivatKm` liefern Zahlen -- eine Zahl trifft deshalb auch den gleichwertigen Text. Alles andere muss exakt
 * übereinstimmen (`'040'` ist nicht `'40'`).
 *
 * @param werte - Erlaubte Werte.
 * @param roh - Wert aus den Daten.
 * @returns `true`, wenn `roh` in der Liste steht.
 */
export function istEinerVon(werte: readonly unknown[], roh: unknown): boolean {
  return werte.some(
    w => w === roh || (typeof roh === 'number' && typeof w === 'string' && w.trim() !== '' && Number(w) === roh),
  );
}

/**
 * Vergleich einer Ankreuz-Bedingung: `bereich` (`von` einschließlich, `bis` ausschließlich, gelesen über
 * `alsVergleichswert`; eine leere Grenze ist offen) oder `werte`. Ein Bereich ohne beide Grenzen ist noch nicht
 * ausgefüllt und zählt nicht -- sonst träfe er jede Zeile.
 *
 * @param w - Vergleichsteil der Bedingung.
 * @param roh - Geprüfter Wert.
 * @returns `true`, wenn die Bedingung zutrifft.
 */
export function trifftVergleich(w: Pick<Bedingung, 'werte' | 'bereich'>, roh: unknown): boolean {
  const { von, bis } = w.bereich ?? { von: '', bis: '' };
  const offenVon = String(von).trim() === '';
  const offenBis = String(bis).trim() === '';
  if (offenVon && offenBis) return istEinerVon(w.werte ?? [], roh);
  const wert = alsVergleichswert(roh);
  return (offenVon || wert >= alsVergleichswert(von)) && (offenBis || wert < alsVergleichswert(bis));
}

/**
 * Prüft eine Ankreuz-Bedingung gegen eine Zeile. Geprüft wird `feld` oder `berechnet`, verglichen per
 * `trifftVergleich`.
 *
 * @param w - Bedingung (`feld` oder `berechnet`, dazu `werte` oder `bereich`).
 * @param zeile - Datenzeile.
 * @returns `true`, wenn die Zeile die Bedingung erfüllt.
 */
export function trifftBedingung(w: Bedingung, zeile: Zeile): boolean {
  return trifftVergleich(w, w.berechnet ? berechneZeile(w.berechnet, zeile) : zeile[w.feld!]);
}

/**
 * Alle Zeilen-Feldnamen einer (ggf. verschachtelten) Rechnung — für Testdaten und Editor-Hinweise.
 *
 * @param b - Rechnung, ggf. verschachtelt.
 * @returns Alle Feldnamen der Operanden (Zahlen entfallen).
 */
export function operandenFelder(b: ZeilenBerechnet): string[] {
  return b.operanden.flatMap(operand => {
    if (typeof operand === 'string') return [operand];
    if (typeof operand === 'number') return [];
    return operandenFelder(operand);
  });
}

/** `"HH:mm"`-Strings kommen so aus den Download-Bodies und dürfen nicht durch `new Date()` laufen. */
const NUR_UHRZEIT = /^(\d{1,2}):(\d{2})/;

/**
 * `Tag`-Felder sind deutsches `"DD.MM.YYYY"` (Tabellen speichern Tage so). `new Date("14.08.2026")` ist
 * je nach Engine `Invalid Date` oder falsch.
 */
const DEUTSCHES_DATUM = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;

/**
 * Liest einen Wert als Datum; deutsches `"DD.MM.YYYY"` wird gesondert geparst.
 *
 * @param value - Datum als `"DD.MM.YYYY"`, ISO-String, Zeitstempel (ms) oder leer.
 * @returns Das Datum, oder `null` bei Leerem/Ungültigem.
 */
export function alsDatum(value: unknown): Date | null {
  // `new Date(null)` ergibt die Epoche statt Invalid Date -- Leerwerte vorher abfangen.
  if (value === null || value === undefined || value === '') return null;
  // Nur Strings aufs deutsche Format prüfen: `letztesDatum` reicht einen ms-Zeitstempel (Zahl) durch, und
  // `new Date("<Zahl als String>")` wäre `Invalid Date` (Parsing statt Epoche-Rechnung).
  if (typeof value === 'string') {
    const deutsch = DEUTSCHES_DATUM.exec(value);
    if (deutsch) {
      const [, tag, monat, jahr] = deutsch;
      const d = new Date(Number(jahr), Number(monat) - 1, Number(tag));
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  const d = new Date(value as string);
  return Number.isNaN(d.getTime()) ? null : d;
}
