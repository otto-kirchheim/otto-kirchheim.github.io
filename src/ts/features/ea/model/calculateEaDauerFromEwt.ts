import type { IDatenEWT } from '@/types';
import dayjs from '@/shared/lib/date/configDayjs';
import realeDauer from '@/shared/lib/date/realeDauer';

/**
 * Berechnet die Dauer eines EA-Eintrags (geleistete höherwertige Arbeit) aus den Arbeitszeiten
 * (`beginE`/`endeE`) eines verknüpften EWT-Eintrags, abzüglich der gesetzlichen Ruhepause nach
 * §4 ArbZG: bei MEHR als 6h Arbeitszeit 30 Minuten Pause, bei mehr als 9h 45 Minuten (die 45 ersetzen
 * die 30, sie addieren sich nicht). Genau 6h bzw. 9h loesen die naechste Stufe noch nicht aus -- ein Freitag mit
 * 6h ohne Pause ergibt 06:00, nicht 05:30. Bewusst unabhängig von den persönlichen Arbeitszeit-/Schicht-Pause-
 * Einstellungen des Nutzers — reine Funktion der rohen Arbeitsdauer, kein Nutzer-Setting.
 *
 * Die Arbeitsdauer ist die tatsächlich vergangene Zeit: in der Nacht der Zeitumstellung zählt die Stunde mit.
 *
 * @param entry - EWT-Eintrag mit Tag, Beginn und Ende (`HH:mm`); Ende <= Beginn gilt als Folgetag.
 * @returns Dauer als `HH:mm` (nie negativ).
 */
export default function calculateEaDauerFromEwt(entry: Pick<IDatenEWT, 'Tag' | 'beginE' | 'endeE'>): string {
  if (!entry.beginE || !entry.endeE) return '';

  // Gleiche Uhrzeiten meinen eine volle Runde, `realeDauer` ergäbe dafür 0.
  const tag = dayjs(entry.Tag);
  const rohMinuten = entry.beginE === entry.endeE ? 24 * 60 : realeDauer(tag, entry.beginE, entry.endeE);

  const pause = rohMinuten > 540 ? 45 : rohMinuten > 360 ? 30 : 0;
  const dauerMinuten = Math.max(0, rohMinuten - pause);

  const stunden = Math.floor(dauerMinuten / 60);
  const minuten = dauerMinuten % 60;
  return `${stunden.toString().padStart(2, '0')}:${minuten.toString().padStart(2, '0')}`;
}
