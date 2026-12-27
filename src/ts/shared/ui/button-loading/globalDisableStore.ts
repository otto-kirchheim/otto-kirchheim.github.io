/**
 * Sperrzustand der Buttons, abonnierbar fuer React-verwaltete Buttons (`DBLoadingButton`). `buttonDisable.ts`
 * setzt `disabled` zusaetzlich per DOM-Sweep fuer native Buttons.
 *
 * Gesperrt wird aus drei Gruenden, die sich nicht gegenseitig aufheben:
 * 1. der Schalter `setGloballyDisabled` (Speichern laeuft, Konflikt, falsches Jahr) -- ausser der genannten Ausnahme,
 * 2. die App-Version ist veraltet (bis zum Neuladen),
 * 3. der Browser ist offline -- ausser fuer Buttons mit `data-offline-ok` (rein lokale Aktionen).
 */

type Listener = () => void;

let disabled = false;
let ausnahme: string | undefined;
let veraltet = false;
const listeners = new Set<Listener>();

/**
 * Liefert den Sperrzustand eines Buttons.
 *
 * @param id - Id des fragenden Buttons; der ausgenommene Button ist vom Schalter befreit (nicht von den anderen Gruenden).
 * @param offlineOk - `true`, wenn der Button auch ohne Verbindung arbeitet (`data-offline-ok`).
 * @returns `true`, wenn der Button gesperrt ist.
 */
export function isGloballyDisabled(id?: string, offlineOk = false): boolean {
  if (veraltet || (!offlineOk && !navigator.onLine)) return true;
  return disabled && (id === undefined || id !== ausnahme);
}

/** Benachrichtigt alle Listener, dass sich der Sperrzustand geaendert haben kann. */
export function meldeSperraenderung(): void {
  for (const listener of listeners) listener();
}

/**
 * Sperrt bis zum Neuladen: die App-Version ist veraltet, es laesst sich nichts mehr senden.
 *
 * @param wert - `false` nur fuer Tests.
 */
export function setVersionVeraltetSperre(wert = true): void {
  if (wert === veraltet) return;
  veraltet = wert;
  meldeSperraenderung();
}

/**
 * Registriert einen Listener fuer Aenderungen des globalen Sperrzustands.
 *
 * @param listener - Callback ohne Argumente.
 * @returns Funktion, die den Listener wieder abmeldet.
 */
export function subscribeGlobalDisable(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Setzt den Schalter und benachrichtigt die Listener; bei unveraendertem Wert passiert nichts.
 *
 * @param next - Neuer Zustand.
 * @param ausser - Id eines Buttons, der trotz Sperre frei bleibt.
 */
export function setGloballyDisabled(next: boolean, ausser?: string): void {
  if (next === disabled && ausser === ausnahme) return;
  disabled = next;
  ausnahme = ausser;
  meldeSperraenderung();
}
