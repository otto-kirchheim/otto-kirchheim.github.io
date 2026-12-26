import type { IDatenEWT } from '@/types';
import dayjs from '@/shared/lib/date/configDayjs';

/**
 * Berechnet die Dauer eines EA-Eintrags (geleistete höherwertige Arbeit) aus den Arbeitszeiten
 * (`beginE`/`endeE`) eines verknüpften EWT-Eintrags, abzüglich der gesetzlichen Ruhepause nach
 * §4 ArbZG: bei MEHR als 6h Arbeitszeit 30 Minuten Pause, bei mehr als 9h 45 Minuten (die 45 ersetzen
 * die 30, sie addieren sich nicht). Genau 6h bzw. 9h loesen die naechste Stufe noch nicht aus -- ein Freitag mit
 * 6h ohne Pause ergibt 06:00, nicht 05:30. Bewusst unabhängig von den persönlichen Arbeitszeit-/Schicht-Pause-
 * Einstellungen des Nutzers — reine Funktion der rohen Arbeitsdauer, kein Nutzer-Setting.
 *
 * @param entry - EWT-Eintrag mit Beginn und Ende (`HH:mm`); Ende <= Beginn gilt als Folgetag.
 * @returns Dauer als `HH:mm` (nie negativ).
 */
export default function calculateEaDauerFromEwt(entry: Pick<IDatenEWT, 'beginE' | 'endeE'>): string {
  if (!entry.beginE || !entry.endeE) return '';

  // dayjs.utc() statt dayjs(): Uhrzeit-Differenz ist reine Uhrzeitangabe, keine Wall-Clock-Elapsed-Time --
  // lokale Zeitzone wuerde beim Tageswechsel (ende.add(1,'day')) in der Nacht der Zeitumstellung
  // (Maerz/Oktober) eine Stunde verschieben.
  const beginn = dayjs.utc(entry.beginE, 'HH:mm');
  let ende = dayjs.utc(entry.endeE, 'HH:mm');
  if (ende.isSameOrBefore(beginn)) ende = ende.add(1, 'day');

  const rohMinuten = ende.diff(beginn, 'minute');
  const pause = rohMinuten > 540 ? 45 : rohMinuten > 360 ? 30 : 0;
  const dauerMinuten = Math.max(0, rohMinuten - pause);

  const stunden = Math.floor(dauerMinuten / 60);
  const minuten = dauerMinuten % 60;
  return `${stunden.toString().padStart(2, '0')}:${minuten.toString().padStart(2, '0')}`;
}
