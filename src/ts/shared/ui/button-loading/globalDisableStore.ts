/**
 * Globaler Sperrzustand fuer `[data-disabler]`-Buttons, abonnierbar fuer React-verwaltete Buttons
 * (`DBLoadingButton`). `buttonDisable.ts` setzt `disabled` per DOM-Sweep; bei einem `DBButton`,
 * dessen `disabled`-Prop React selbst steuert, ueberschreibt der naechste Re-Render diesen Sweep
 * (beobachtet: `clearLoading('btnESE')` setzte `btnESE.disabled` auf `false`, obwohl ein globales
 * `buttonDisable(true)` noch aktiv war). `DBLoadingButton` verrechnet deshalb diesen Store mit
 * seinem eigenen Ladezustand.
 */

type Listener = () => void;

let disabled = false;
let ausnahme: string | undefined;
const listeners = new Set<Listener>();

/**
 * Liefert den globalen Sperrzustand.
 *
 * @param id - Id des fragenden Buttons; der ausgenommene Button gilt als frei.
 * @returns `true`, wenn `[data-disabler]`-Buttons global gesperrt sind.
 */
export function isGloballyDisabled(id?: string): boolean {
  return disabled && (id === undefined || id !== ausnahme);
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
 * Setzt den globalen Sperrzustand und benachrichtigt die Listener; bei unveraendertem Wert passiert nichts.
 *
 * @param next - Neuer Zustand.
 * @param ausser - Id eines Buttons, der trotz Sperre frei bleibt.
 */
export function setGloballyDisabled(next: boolean, ausser?: string): void {
  if (next === disabled && ausser === ausnahme) return;
  disabled = next;
  ausnahme = ausser;
  for (const listener of listeners) listener();
}
