import type { IDatenEWT } from '@/types';
import type { Dayjs } from 'dayjs';
import dayjs from '@/shared/lib/date/configDayjs';
import ewtZeitpunkte, { type EwtZeiten } from './ewtZeitpunkte';

/**
 * Tag, auf den der größere Teil einer Zeitspanne über Mitternacht fällt; bei Gleichstand der Starttag.
 *
 * @param von - Beginn.
 * @param ende - Ende; liegt es nicht nach dem Beginn, gilt der Folgetag.
 * @returns `YYYY-MM-DD`.
 */
function mehrheitsTag(von: Dayjs, ende: Dayjs): string {
  const bis = ende.isAfter(von) ? ende : ende.add(1, 'day');
  const mitternacht = von.startOf('day').add(1, 'day');
  const erster = Math.min(mitternacht.diff(von, 'minute'), bis.diff(von, 'minute'));
  const zweiter = Math.max(0, bis.diff(mitternacht, 'minute'));
  return (zweiter > erster ? mitternacht : von).format('YYYY-MM-DD');
}

/**
 * Ermittelt den Buchungstag eines EWT-Eintrags: der Tag, auf den der größere Teil der Abwesenheit von der
 * Wohnung fällt, ohne Wohnungszeiten der größere Teil der Arbeitszeit.
 *
 * @param row - EWT-Zeile mit `Tag` und Uhrzeiten (`HH:mm`).
 * @returns Buchungstag als `YYYY-MM-DD`; bei fehlenden Zeiten der Starttag, bei ungültigem `Tag` dessen Rohwert.
 */
export default function calculateBuchungstagEwt(row: IDatenEWT | EwtZeiten): string {
  const tag = dayjs(row.Tag);
  if (!tag.isValid()) return row.Tag;

  const zeit = ewtZeitpunkte(row as EwtZeiten);
  const [von, bis] = zeit.abWE && zeit.anWE ? [zeit.abWE, zeit.anWE] : [zeit.beginE, zeit.endeE];
  if (!von || !bis) return tag.format('YYYY-MM-DD');

  return mehrheitsTag(von, bis);
}
