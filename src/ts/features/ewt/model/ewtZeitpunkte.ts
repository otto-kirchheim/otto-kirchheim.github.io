import type { Dayjs } from 'dayjs';
import dayjs from '@/shared/lib/date/configDayjs';
import { uhrzeitAm } from '@/shared/lib/date/realeDauer';

/** Zeitfelder einer EWT in ihrer zeitlichen Reihenfolge. */
export const EWT_ZEITFELDER = ['abWE', 'beginE', 'ab1E', 'anEE', 'abEE', 'an1E', 'endeE', 'anWE'] as const;

export type EwtZeitfeld = (typeof EWT_ZEITFELDER)[number];

/** `HH:mm`; bewusst kein `dayjs`-Parsen, die Funktion läuft je Zeile und Monat. */
const UHRZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Starttag und Uhrzeiten (`HH:mm`) einer EWT. */
export type EwtZeiten = { Tag: string } & Partial<Record<EwtZeitfeld, string | null>>;

/**
 * Legt die Uhrzeiten einer EWT auf Zeitpunkte. `Tag` ist der Tag des Schichtbeginns; die Abfahrt von der Wohnung
 * darf davor am Vortag liegen. Jede andere Zeit ist das erste Vorkommen ab der ersten Zeit der Zeile.
 *
 * @param row - EWT-Zeile.
 * @returns Zeitpunkte der gefüllten, gültigen Felder; leer bei ungültigem `Tag`.
 */
export default function ewtZeitpunkte(row: EwtZeiten): Partial<Record<EwtZeitfeld, Dayjs>> {
  const tag = dayjs(row.Tag).startOf('day');
  if (!tag.isValid()) return {};

  const uhrzeiten = EWT_ZEITFELDER.flatMap(feld => {
    const wert = row[feld];
    return wert && UHRZEIT.test(wert) ? [[feld, wert] as const] : [];
  });
  if (uhrzeiten.length === 0) return {};

  const [ankerFeld, ankerZeit] = uhrzeiten[0]!;
  let anker = uhrzeitAm(tag, ankerZeit);
  // Abfahrt kurz vor Mitternacht bei Arbeitsbeginn danach: sie gehört zum Vortag.
  const beginn = uhrzeiten.find(([feld]) => feld === 'beginE')?.[1];
  if (ankerFeld === 'abWE' && beginn && anker.diff(uhrzeitAm(tag, beginn), 'minute') > 12 * 60)
    anker = uhrzeitAm(tag.subtract(1, 'day'), ankerZeit);

  const ankerTag = anker.startOf('day');
  return Object.fromEntries(
    uhrzeiten.map(([feld, wert]) => {
      const zeit = uhrzeitAm(ankerTag, wert);
      return [feld, zeit.isBefore(anker) ? uhrzeitAm(ankerTag.add(1, 'day'), wert) : zeit];
    }),
  );
}
