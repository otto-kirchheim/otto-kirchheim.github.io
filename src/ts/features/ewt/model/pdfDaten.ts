import type { FeaturePdfContext } from '@/shared/lib/feature';
import ewtTage, { ewtZeitbaender, type EwtTag } from '@/features/ewt/model/ewtAbwesenheit';
import dayjs from '@/shared/lib/date/configDayjs';
import { pdfZeilen } from '@/shared/lib/pdf/pdfZeilen';
import { formatiereWert } from '@/shared/lib/pdf/format';
import type { IDatenEWT } from '@/types';

export interface IPdfEWT {
  /** Nur der Tag des Monats (`"05"`), für die Tag-Spalte. */
  Buchungstag: string;
  /**
   * Volles Datum des Buchungstags (`TT.MM.JJJJ`). `Buchungstag` allein ist als Datum unlesbar -- ein
   * `letztesDatum` darüber (Unterschriftsdatum) fiele immer auf heute zurück.
   */
  BuchungstagDatum: string;
  Einsatzort: string;
  Schicht: string;
  abWE?: string;
  ab1E?: string;
  anEE?: string;
  beginE?: string;
  endeE?: string;
  abEE?: string;
  an1E?: string;
  anWE?: string;
  berechnen: boolean;
  // Vorberechnete Werte, erst durch `ewtAbgeleiteteWerte()` (`features/ewt/model/pdfDaten.ts`) berechnet,
  // deshalb optional statt vom Typsystem erzwungen. Renderer-seitig immer vorhanden, sobald
  // `ewtAbgeleiteteWerte()` durchgelaufen ist.
  DauerWohnung?: string;
  DauerErsteTkgSt?: string;
  Wohnung8bis14?: boolean;
  Wohnung14bis24?: boolean;
  WohnungUeber24?: boolean;
  BeamterUeber8Wohnung?: boolean;
  TkgSt8bis24?: boolean;
  TkgStUeber24?: boolean;
}

export type IEwtPdfBody = {
  Daten: {
    EWT: IPdfEWT[];
  };
};

const STUNDE = 60;

export interface EwtAbgeleiteteWerte {
  DauerWohnung: string;
  DauerErsteTkgSt: string;
  Wohnung8bis14: boolean;
  Wohnung14bis24: boolean;
  WohnungUeber24: boolean;
  BeamterUeber8Wohnung: boolean;
  TkgSt8bis24: boolean;
  TkgStUeber24: boolean;
}

/** Werte der übrigen Zeilen eines Tages: Dauer und Anzahl stehen nur einmal je Tag. */
const OHNE_WERTE: EwtAbgeleiteteWerte = {
  DauerWohnung: '',
  DauerErsteTkgSt: '',
  Wohnung8bis14: false,
  Wohnung14bis24: false,
  WohnungUeber24: false,
  BeamterUeber8Wohnung: false,
  TkgSt8bis24: false,
  TkgStUeber24: false,
};

/**
 * Vorberechnete Dauern und Ankreuzfelder eines Tages. `beamter` (= `VorgabenU.Pers.TB !== 'Tarifkraft'`)
 * kommt nicht aus den Zeilen; `BeamterUeber8Wohnung` ist der einzige feldübergreifende Fall.
 *
 * Die Boolean-Felder im Editor über `Bedingung.bereich: { von: 1, bis: 2 }` als Ankreuz-Quelle
 * verwenden, nicht über `werte` (nur für `string`-Auswahl gebaut); `alsVergleichswert` macht `true`/`false`
 * zu `1`/`0`.
 *
 * Ohne Besuch der ersten Tätigkeitsstätte bleibt `DauerErsteTkgSt` leer, die steuerfreie Anzahl wird trotzdem angekreuzt.
 *
 * @param tag - Summen des Tages (`ewtTage`).
 * @param beamter - `true` für Beamte (`TB !== 'Tarifkraft'`).
 * @returns Dauern als Text sowie die Ankreuzfelder der Zeitbänder.
 */
export function ewtAbgeleiteteWerte(
  tag: Pick<EwtTag<unknown>, 'wohnung' | 'steuerfrei' | 'tkgStBesucht'>,
  beamter: boolean,
): EwtAbgeleiteteWerte {
  return {
    DauerWohnung: formatiereWert(tag.wohnung, 'H:mm'),
    DauerErsteTkgSt: tag.tkgStBesucht ? formatiereWert(tag.steuerfrei, 'H:mm') : '',
    ...ewtZeitbaender(tag),
    BeamterUeber8Wohnung: beamter && tag.wohnung > 8 * STUNDE,
  };
}

/** Ankreuzfelder der Zeitbaender -- mindestens eines muss gesetzt sein, damit ein Tag gedruckt wird. */
const ZEITBAENDER = [
  'Wohnung8bis14',
  'Wohnung14bis24',
  'WohnungUeber24',
  'BeamterUeber8Wohnung',
  'TkgSt8bis24',
  'TkgStUeber24',
] as const satisfies readonly (keyof EwtAbgeleiteteWerte)[];

/**
 * Darf der Tag auf den Zettel? Nur, wenn mindestens ein Zeitband angekreuzt ist. Eine Abwesenheit bis einschliesslich 8h
 * (ab/an Wohnung, ebenso erste Taetigkeitsstaette) kreuzt nichts an und bringt keinen Anspruch -- sie wird nicht gedruckt.
 *
 * @param werte - Abgeleitete Werte des Tages (`ewtAbgeleiteteWerte`).
 * @returns `true`, wenn mindestens ein Zeitband-Feld `true` ist.
 */
export function ewtZeileDruckbar(werte: Pick<EwtAbgeleiteteWerte, (typeof ZEITBAENDER)[number]>): boolean {
  return ZEITBAENDER.some(feld => werte[feld]);
}

/**
 * Bildet die Schichtkuerzel `SP` und `BN` auf `T` bzw. `N` ab (Kuerzel der PDF-Vorlage).
 *
 * @param schicht - Schichtkuerzel der Tabelle.
 * @returns Kuerzel fuer den Druck; unbekannte bleiben unveraendert.
 */
function normalizeEwtSchichtForDownload(schicht: string): string {
  if (schicht === 'SP') return 'T';
  if (schicht === 'BN') return 'N';
  return schicht;
}

/**
 * Baut die PDF-Daten der EWT: je Tag des Exportmonats die Zeilen mit ihren Uhrzeiten, Dauern und Zeitband-Haekchen
 * zusammengefasst in der letzten Zeile des Tages. Tage ohne angekreuztes Zeitband (Abwesenheit bis 8h) fallen weg,
 * siehe `ewtZeileDruckbar`. Bei Beamten steht eine ueber Mitternacht geteilte Schicht an beiden Tagen (`ewtTage`).
 *
 * @param context - Exportmonat, persoenliche Vorgaben u. a. (`FeaturePdfContext`).
 * @returns `Daten.EWT` in der Form der Vorlagen-Pipeline.
 */
export function baueEwtPdfDaten(context: FeaturePdfContext): { Daten: IEwtPdfBody['Daten'] } {
  const { monat, jahr, vorgabenU } = context;
  // Beamter = TB !== 'Tarifkraft' (Konvention wie in calculateBerechnungRows.ts).
  const beamter = vorgabenU.Pers.TB !== 'Tarifkraft';
  // Die Einsatzort-Auswahl speichert nur die Tätigkeitsstätte (`Fahrzeit[].key`); für den Druck
  // wird die Beschreibung (`Fahrzeit[].text`) angehängt.
  const einsatzortBeschreibung = new Map(vorgabenU.Fahrzeit.map(fz => [fz.key, fz.text]));

  const EWT = ewtTage(pdfZeilen<IDatenEWT<string>>(context, 'EWT'), beamter).flatMap(tag => {
    const datum = dayjs(tag.datum);
    if (datum.year() !== jahr || datum.month() + 1 !== monat) return [];
    const werte = ewtAbgeleiteteWerte(tag, beamter);
    if (!ewtZeileDruckbar(werte)) return [];

    return tag.abschnitte.map(({ zeile, zeiten }, index): IPdfEWT => ({
      Buchungstag: datum.format('DD'),
      BuchungstagDatum: datum.format('DD.MM.YYYY'),
      Einsatzort: [zeile.Einsatzort, einsatzortBeschreibung.get(zeile.Einsatzort)].filter(Boolean).join(' | '),
      Schicht: normalizeEwtSchichtForDownload(zeile.Schicht),
      abWE: zeiten.abWE,
      ab1E: zeiten.ab1E,
      anEE: zeiten.anEE,
      beginE: zeiten.beginE,
      endeE: zeiten.endeE,
      abEE: zeiten.abEE,
      an1E: zeiten.an1E,
      anWE: zeiten.anWE,
      berechnen: zeile.berechnen,
      // Vorberechnete Dauer-/Zeitband-Felder stehen mit im Zeilenobjekt, `build()` liest sie als
      // normale Datenpfade (Daten.EWT[].DauerWohnung etc.).
      ...(index === tag.abschnitte.length - 1 ? werte : OHNE_WERTE),
    }));
  });

  return { Daten: { EWT } };
}
