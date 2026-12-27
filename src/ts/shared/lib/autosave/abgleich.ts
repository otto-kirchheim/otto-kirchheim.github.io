/**
 * Abgleich mit dem Server nach einer Offline-Phase: erst laden (Hook `session:load-month`), dann senden. Ein anderes
 * Geraet kann inzwischen dieselbe Zeile geaendert haben; blindes Senden wuerde sie ueberschreiben. Es laeuft immer
 * hoechstens ein Abgleich, alle Aufrufer warten auf denselben.
 */

import { getStoredMonatJahr } from '@/shared/lib/date/dateStorage';
import { getHook } from '@/shared/lib/feature/hookRegistry';
import { merkeBenutzer } from '@/shared/lib/storage/benutzerStand';
import { istKonfliktOffen } from './konfliktStatus';

/** Offline gestartet: die Daten wurden in dieser Sitzung noch nicht geladen. */
let ladenOffen = false;

/** Seit dem letzten Laden war die App offline. */
let abgleichOffen = false;

let lauf: Promise<boolean> | null = null;

/** Merkt vor, dass beim Verbinden auch ohne offene Aenderungen geladen wird (Offline-Start). */
export function merkeLadenOffen(): void {
  ladenOffen = true;
}

/** Merkt vor, dass offene Aenderungen erst nach einem Abgleich gesendet werden. */
export function merkeAbgleichOffen(): void {
  abgleichOffen = true;
}

/** Die Serverdaten sind geladen und abgeglichen. */
export function ladenErledigt(): void {
  ladenOffen = false;
  abgleichOffen = false;
}

/** @returns `true`, solange vor dem Senden ein Abgleich aussteht oder laeuft. */
export function brauchtAbgleich(): boolean {
  return ladenOffen || abgleichOffen || lauf !== null;
}

/** @returns Ende des laufenden Abgleichs, `null` wenn keiner laeuft. */
export function laufenderAbgleich(): Promise<unknown> | null {
  return lauf;
}

/** Laedt den angezeigten Monat ueber den Hook; ohne registrierten Hook gilt der Stand als aktuell. */
async function laden(): Promise<boolean> {
  const hook = getHook('session:load-month');
  if (!hook) return true;
  const { monat, jahr } = getStoredMonatJahr();
  const derselbeBenutzer = merkeBenutzer();
  try {
    // Eine verworfene Antwort (Abmelden, Benutzerwechsel) ist kein Abgleich.
    return (await hook(monat, jahr)) !== false && derselbeBenutzer();
  } catch (err: unknown) {
    console.error('[Abgleich] Laden vor dem Speichern fehlgeschlagen:', err);
    return false;
  }
}

/**
 * Gleicht ab, falls noetig: nach einem Offline-Start immer, nach einer Offline-Phase nur mit offenen Aenderungen.
 *
 * @param hatOffenes - Gibt es etwas zu senden?
 * @param sichere - Schreibt offene Tabellenzeilen in den Storage, bevor das Laden die Tabellen neu befuellt.
 * @returns `true`, wenn gesendet werden darf; `false` offline, bei Ladefehler oder offenem Konflikt.
 */
export async function gleicheAb(hatOffenes: () => boolean, sichere: () => void): Promise<boolean> {
  if (!navigator.onLine) return false;
  if (!lauf) {
    if (!ladenOffen && !(abgleichOffen && hatOffenes())) {
      abgleichOffen = false;
      return !istKonfliktOffen();
    }
    sichere();
    lauf = laden()
      .then(geladen => {
        if (geladen) ladenErledigt();
        return geladen;
      })
      .finally(() => {
        lauf = null;
      });
  }
  return (await lauf) && !istKonfliktOffen();
}
