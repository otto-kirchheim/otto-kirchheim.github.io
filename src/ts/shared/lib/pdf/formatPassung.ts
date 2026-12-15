import { datumTokens, pruefeFormat } from '@otto-kirchheim/nebengeld-shared';
import { formatiereWert } from './format';

/** Art eines Rohwerts, wie ihn die Formate lesen (siehe `format.ts`). */
type WertArt = 'leer' | 'zahl' | 'datum' | 'zeitstempel' | 'uhrzeit' | 'text' | 'boolean' | 'liste' | 'objekt';

/** Schreibweise der Wertart im Satz ("ein Datum", "eine Zahl"). */
const ARTIKEL: Record<WertArt, string> = {
  leer: 'leer',
  zahl: 'eine Zahl',
  datum: 'ein Datum',
  zeitstempel: 'ein Zeitstempel',
  uhrzeit: 'eine Uhrzeit',
  text: 'Text',
  boolean: 'ein Ja/Nein-Wert',
  liste: 'eine Liste',
  objekt: 'ein Objekt',
};

/** Kurzbezeichnung für die Anzeige hinter dem Rohwert. */
const KURZ: Record<WertArt, string> = {
  leer: 'leer',
  zahl: 'Zahl',
  datum: 'Datum',
  zeitstempel: 'Zeitstempel',
  uhrzeit: 'Uhrzeit',
  text: 'Text',
  boolean: 'Ja/Nein',
  liste: 'Liste',
  objekt: 'Objekt',
};

const UHRZEIT = /^\d{1,2}:\d{2}/;
const ZAHL = /^-?\d+(\.\d+)?$/;
const DATUM = /^(\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{2}-\d{2}.*)$/;
/** Ab hier ist eine Zahl kein Minutenwert mehr, sondern ein ms-Zeitstempel (`letztesDatum`). */
const ZEITSTEMPEL_AB = 1e11;

/**
 * Bestimmt die Art eines Rohwerts so, wie die Formate ihn lesen.
 *
 * @param roh - Wert aus den Nutzdaten.
 * @returns Die Wertart.
 */
export function wertArt(roh: unknown): WertArt {
  if (roh === null || roh === undefined || roh === '') return 'leer';
  if (typeof roh === 'boolean' || roh === 'true' || roh === 'false') return 'boolean';
  if (Array.isArray(roh)) return roh.some(t => t !== null && t !== undefined && t !== '') ? 'liste' : 'leer';
  if (roh instanceof Date) return 'datum';
  if (typeof roh === 'object') return 'objekt';
  if (typeof roh === 'number') {
    if (!Number.isFinite(roh)) return 'leer';
    return Math.abs(roh) >= ZEITSTEMPEL_AB ? 'zeitstempel' : 'zahl';
  }
  const text = String(roh).trim();
  if (UHRZEIT.test(text) && !DATUM.test(text)) return 'uhrzeit';
  if (DATUM.test(text)) return 'datum';
  if (ZAHL.test(text)) return 'zahl';
  return 'text';
}

type MusterArt = 'zahl' | 'zeit' | 'monat' | 'tag' | 'datum' | 'liste' | 'oe' | 'jaNein' | 'gross';

/**
 * Ordnet ein gültiges Format der Lesart zu, die der Renderer für den Rohwert wählt (`datumFormatierer`).
 *
 * @param format - Format-Muster.
 * @returns Die Lesart, `undefined` bei ungültigem Muster.
 */
function musterArt(format: string): MusterArt | undefined {
  const { art, fehler } = pruefeFormat(format);
  if (fehler || !art) return undefined;
  if (art === 'zahl') return 'zahl';
  if (art === 'schluessel') {
    const zuordnung: Record<string, MusterArt> = {
      '@liste': 'liste',
      '@oe': 'oe',
      '@jaNein': 'jaNein',
      '@grossbuchstaben': 'gross',
    };
    return zuordnung[format];
  }
  const tokens = datumTokens(format);
  if (tokens.every(t => /^[Hms]{1,2}$/.test(t))) return 'zeit';
  if (tokens.every(t => /^M{1,4}$/.test(t))) return 'monat';
  if (tokens.every(t => /^D{1,2}$/.test(t))) return 'tag';
  return 'datum';
}

/**
 * Enthält ein Datums-Text eine Uhrzeit (`2026-03-15T08:30`, `15.03.2026 08:30`)?
 *
 * @param roh - Rohwert der Art `datum`.
 * @returns `true`, wenn eine Uhrzeit enthalten ist; ein `Date`-Objekt zählt als vollständig.
 */
function enthaeltUhrzeit(roh: unknown): boolean {
  return typeof roh !== 'string' || /\d{1,2}:\d{2}/.test(roh);
}

/** Ergebnis des Abgleichs von Rohwert und Format. */
interface FormatPassung {
  /** Wertart der Eingabe. */
  art: WertArt;
  /** Kurzbezeichnung der Art für die Anzeige. */
  artText: string;
  /** Ausgabe nach dem Format (leer, wenn nichts darstellbar ist). */
  ausgabe: string;
  /** Klartext-Hinweis, wenn das Format zur Eingabe nicht passt oder nichts bewirkt; sonst `undefined`. */
  hinweis?: string;
  /** `warnung` = Ausgabe wahrscheinlich nicht wie gewünscht, `info` = nur zur Kenntnis (z. B. leere Eingabe). */
  stufe?: 'warnung' | 'info';
}

/**
 * Prüft, ob ein Format zur Art der Eingabe passt, und liefert die tatsächliche Ausgabe. Bewusst nur Hinweise:
 * gespeichert wird immer (Hinweis statt Blockieren). Sagt nichts zur Syntax des Musters, die prüft `pruefeFormat`.
 *
 * @param roh - Rohwert aus den Nutzdaten.
 * @param format - Gültiges Format-Muster; bei ungültigem Muster gibt es keinen Hinweis (die Syntaxmeldung steht schon da).
 * @returns Art, Ausgabe und gegebenenfalls Hinweis.
 */
export function pruefeFormatPassung(roh: unknown, format: string): FormatPassung {
  const art = wertArt(roh);
  const artText = KURZ[art];
  let ausgabe = '';
  try {
    ausgabe = formatiereWert(roh, format);
  } catch {
    return { art, artText, ausgabe, hinweis: 'Format lässt sich auf diese Eingabe nicht anwenden', stufe: 'warnung' };
  }
  const muster = musterArt(format);
  if (!muster) return { art, artText, ausgabe };
  if (art === 'leer')
    return { art, artText, ausgabe, hinweis: 'Eingabe ist leer – nichts zu formatieren', stufe: 'info' };

  const warnung = (hinweis: string): FormatPassung => ({ art, artText, ausgabe, hinweis, stufe: 'warnung' });
  const info = (hinweis: string): FormatPassung => ({ art, artText, ausgabe, hinweis, stufe: 'info' });
  const istDatum = art === 'datum' || art === 'zeitstempel';

  switch (muster) {
    case 'zahl':
      if (art === 'zahl' || art === 'zeitstempel') break;
      return warnung(
        `Eingabe ist ${ARTIKEL[art]}, keine Zahl – das Zahlenmuster wirkt nicht, der Wert bleibt unverändert`,
      );
    case 'zeit':
      if (art === 'uhrzeit' || (art === 'datum' && enthaeltUhrzeit(roh))) break;
      if (art === 'datum')
        return warnung(
          'Eingabe ist ein Datum ohne Uhrzeit – das Zeitmuster zeigt eine Uhrzeit, die nicht in der Eingabe steht',
        );
      if (art === 'zeitstempel')
        return warnung(
          'Ein Zeitstempel wird als Minuten gelesen, nicht als Uhrzeit – Ausgabe ist eine unsinnige Dauer',
        );
      if (art === 'zahl') return info('Zahl wird als Minuten gelesen (90 → 1:30)');
      return warnung(`Eingabe ist ${ARTIKEL[art]} – als Uhrzeit oder Dauer nicht lesbar, Ausgabe bleibt leer`);
    case 'monat':
      if (art === 'zahl')
        return ausgabe === ''
          ? warnung('Monatsnummer muss zwischen 1 und 12 liegen')
          : info('Zahl wird als Monatsnummer gelesen');
      if (istDatum) break;
      return warnung(`Eingabe ist ${ARTIKEL[art]} – weder Monatsnummer noch Datum, Ausgabe bleibt leer`);
    case 'tag':
      if (istDatum) break;
      if (art === 'zahl')
        return ausgabe === ''
          ? warnung('Tag muss zwischen 1 und 31 liegen')
          : info('Zahl wird als Tag des Monats gelesen');
      return warnung(`Eingabe ist ${ARTIKEL[art]} – weder Tag noch Datum, Ausgabe bleibt leer`);
    case 'datum':
      if (istDatum) break;
      if (art === 'uhrzeit')
        return warnung('Eingabe ist eine Uhrzeit ohne Datum – das Datumsmuster findet kein Datum, Ausgabe bleibt leer');
      if (art === 'zahl')
        return warnung(
          ausgabe === ''
            ? 'Eingabe ist eine Zahl – kein Datum, Ausgabe bleibt leer'
            : 'Eingabe ist eine Zahl – sie würde als Zeitstempel gelesen (1970), kein sinnvolles Datum',
        );
      return warnung(`Eingabe ist ${ARTIKEL[art]} – kein Datum, Ausgabe bleibt leer`);
    case 'liste':
    case 'oe':
      if (art === 'liste') break;
      return info(`Eingabe ist ${ARTIKEL[art]}, keine Liste – wird unverändert als Text ausgegeben`);
    case 'jaNein':
      if (art === 'boolean') break;
      return warnung(`Eingabe ist ${ARTIKEL[art]}, kein Ja/Nein-Wert – ergibt immer „Nein“`);
    case 'gross':
      if (art === 'liste' || art === 'objekt')
        return warnung(`Eingabe ist ${ARTIKEL[art]} – keine Großschreibung möglich`);
      break;
  }
  // Auffangnetz: Eingabe vorhanden, Muster passt formal, trotzdem kommt nichts heraus.
  if (ausgabe === '') return warnung('Ausgabe bleibt leer, obwohl die Eingabe nicht leer ist');
  return { art, artText, ausgabe };
}
