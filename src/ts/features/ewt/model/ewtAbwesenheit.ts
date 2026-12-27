import type { Dayjs } from 'dayjs';
import calculateBuchungstagEwt from './calculateBuchungstagEwt';
import ewtZeitpunkte, { EWT_ZEITFELDER, type EwtZeitfeld, type EwtZeiten } from './ewtZeitpunkte';

/** Anteil einer EWT-Zeile an einem Tag. */
export interface EwtAbschnitt<T> {
  zeile: T;
  /** Uhrzeiten, die auf diesen Tag fallen; an einer geteilten Abwesenheit `24:00` bzw. `00:00`. */
  zeiten: Partial<Record<EwtZeitfeld, string>>;
  /** Abwesenheit von der Wohnung in Minuten. */
  wohnung: number;
  /** Abwesenheit für die steuerfreien Spalten in Minuten. */
  steuerfrei: number;
}

/** Alle Abwesenheiten eines Tages, zusammengefasst. */
export interface EwtTag<T> {
  /** `YYYY-MM-DD`. */
  datum: string;
  abschnitte: EwtAbschnitt<T>[];
  wohnung: number;
  steuerfrei: number;
  /** An dem Tag wurde die erste Tätigkeitsstätte aufgesucht. */
  tkgStBesucht: boolean;
}

type Spanne = readonly [Dayjs, Dayjs];

/** Zeiten, die um Mitternacht zum ablaufenden Tag gehören (`24:00`). */
const ENDE_FELDER: ReadonlySet<EwtZeitfeld> = new Set(['abEE', 'an1E', 'endeE', 'anWE']);

const STUNDE = 60;

/**
 * Minuten einer Spanne, die in `[von, bis)` liegen.
 *
 * @param spanne - Zeitspanne oder `null`.
 * @param von - Beginn des Fensters.
 * @param bis - Ende des Fensters.
 * @returns Minuten, nie negativ.
 */
function anteil(spanne: Spanne | null, von: Dayjs, bis: Dayjs): number {
  if (!spanne) return 0;
  const start = spanne[0].isAfter(von) ? spanne[0] : von;
  const ende = spanne[1].isBefore(bis) ? spanne[1] : bis;
  return Math.max(0, ende.diff(start, 'minute'));
}

/**
 * Teilt die Abwesenheit eines Beamten an Mitternacht? Ausnahme ohne Übernachtung: Beginn nach 16 Uhr und Ende
 * vor 8 Uhr des Folgetags zählen ungeteilt am Tag mit dem größeren Anteil.
 *
 * @param spanne - Abwesenheit.
 * @returns `true`, wenn je Kalendertag zu rechnen ist.
 */
function beamtenTeilung([von, bis]: Spanne): boolean {
  const mitternacht = von.startOf('day').add(1, 'day');
  if (!bis.isAfter(mitternacht)) return false;
  const nacht =
    von.hour() * STUNDE + von.minute() > 16 * STUNDE &&
    bis.isSame(mitternacht, 'day') &&
    bis.hour() * STUNDE + bis.minute() < 8 * STUNDE;
  return !nacht;
}

/**
 * Zerlegt eine Zeile in ihre Tagesanteile.
 *
 * @param zeile - EWT-Zeile.
 * @param beamter - Beamte rechnen über Mitternacht je Kalendertag.
 * @returns Anteile mit ihrem Datum.
 */
function abschnitteDer<T extends EwtZeiten>(zeile: T, beamter: boolean): (EwtAbschnitt<T> & { datum: string })[] {
  const punkte = ewtZeitpunkte(zeile);
  const uhrzeiten: Partial<Record<EwtZeitfeld, string>> = Object.fromEntries(
    EWT_ZEITFELDER.flatMap(feld => (zeile[feld] ? [[feld, zeile[feld]]] : [])),
  );
  const wohnung: Spanne | null = punkte.abWE && punkte.anWE ? [punkte.abWE, punkte.anWE] : null;
  const von = punkte.ab1E ?? punkte.abWE;
  const bis = punkte.an1E ?? punkte.anWE;
  const steuerfrei: Spanne | null = von && bis ? [von, bis] : null;
  const spanne = wohnung ?? steuerfrei;

  if (!beamter || !spanne || !beamtenTeilung(spanne)) {
    return [
      {
        zeile,
        datum: calculateBuchungstagEwt(zeile),
        zeiten: uhrzeiten,
        wohnung: wohnung ? Math.max(0, wohnung[1].diff(wohnung[0], 'minute')) : 0,
        steuerfrei: steuerfrei ? Math.max(0, steuerfrei[1].diff(steuerfrei[0], 'minute')) : 0,
      },
    ];
  }

  const tage: Dayjs[] = [];
  for (let tag = spanne[0].startOf('day'); tag.isBefore(spanne[1]); tag = tag.add(1, 'day')) tage.push(tag);

  return tage.map((tag, index) => {
    const ende = tag.add(1, 'day');
    const zeiten: Partial<Record<EwtZeitfeld, string>> = {};
    for (const feld of EWT_ZEITFELDER) {
      const zeit = punkte[feld];
      if (!zeit) continue;
      // Genau Mitternacht gehört bei Ende-Zeiten zum ablaufenden Tag.
      const amEnde = ENDE_FELDER.has(feld) && zeit.isSame(zeit.startOf('day'));
      const tagDerZeit = (amEnde ? zeit.subtract(1, 'minute') : zeit).startOf('day');
      const ziel = tage.findIndex(t => t.isSame(tagDerZeit, 'day'));
      const zielIndex = ziel >= 0 ? ziel : tagDerZeit.isBefore(tage[0]) ? 0 : tage.length - 1;
      if (zielIndex === index) zeiten[feld] = amEnde ? '24:00' : uhrzeiten[feld];
    }
    if (wohnung && wohnung[0].isBefore(tag)) zeiten.abWE = '00:00';
    if (wohnung && wohnung[1].isAfter(ende)) zeiten.anWE = '24:00';

    return {
      zeile,
      datum: tag.format('YYYY-MM-DD'),
      zeiten,
      wohnung: anteil(wohnung, tag, ende),
      steuerfrei: anteil(steuerfrei, tag, ende),
    };
  });
}

/**
 * Fasst EWT-Zeilen je Tag zusammen. Grundlage für Berechnung und PDF: Dauer und Anzahl der Abwesenheiten
 * gelten je Tag, nicht je Zeile. Tarifkräfte zählen eine Abwesenheit über Mitternacht am Tag mit dem größeren
 * Anteil, Beamte je Kalendertag (Ausnahme siehe `beamtenTeilung`).
 *
 * @param zeilen - EWT-Zeilen (alle Monate); der Aufrufer filtert die Tage.
 * @param beamter - `true` für Beamte.
 * @returns Tage in zeitlicher Folge; Abschnitte in der Reihenfolge der Zeilen.
 */
export default function ewtTage<T extends EwtZeiten>(zeilen: readonly T[], beamter: boolean): EwtTag<T>[] {
  const tage = new Map<string, EwtTag<T>>();

  for (const zeile of zeilen) {
    for (const { datum, ...abschnitt } of abschnitteDer(zeile, beamter)) {
      const tag = tage.get(datum) ?? { datum, abschnitte: [], wohnung: 0, steuerfrei: 0, tkgStBesucht: false };
      tag.abschnitte.push(abschnitt);
      tag.wohnung += abschnitt.wohnung;
      tag.steuerfrei += abschnitt.steuerfrei;
      tag.tkgStBesucht ||= Boolean(zeile.ab1E || zeile.an1E);
      tage.set(datum, tag);
    }
  }

  return [...tage.values()].sort((a, b) => a.datum.localeCompare(b.datum));
}

/**
 * Zeitbänder eines Tages. Eine Stufe zählt erst über ihrer Grenze (ab x:01).
 *
 * @param tag - Summen des Tages.
 * @returns Ankreuzfelder für Abwesenheit von der Wohnung und steuerfreie Abwesenheit.
 */
export function ewtZeitbaender({ wohnung, steuerfrei }: Pick<EwtTag<unknown>, 'wohnung' | 'steuerfrei'>) {
  return {
    Wohnung8bis14: wohnung > 8 * STUNDE && wohnung <= 14 * STUNDE,
    Wohnung14bis24: wohnung > 14 * STUNDE && wohnung <= 24 * STUNDE,
    WohnungUeber24: wohnung > 24 * STUNDE,
    TkgSt8bis24: steuerfrei > 8 * STUNDE && steuerfrei <= 24 * STUNDE,
    TkgStUeber24: steuerfrei > 24 * STUNDE,
  };
}
