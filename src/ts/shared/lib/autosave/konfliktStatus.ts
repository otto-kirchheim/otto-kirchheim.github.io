/** Ist ein Konflikt zwischen lokalem Stand und Server noch nicht entschieden? Dann darf nichts automatisch gesendet werden. */
let offen = false;

/**
 * Merkt, ob ein Konflikt offen ist (gesetzt von `app/session/loadUserDaten`).
 *
 * @param wert - `true`, solange der Benutzer noch nicht entschieden hat.
 */
export function setKonfliktOffen(wert: boolean): void {
  offen = wert;
}

/**
 * Wartet ein Konflikt auf die Entscheidung des Benutzers?
 *
 * @returns `true`, solange der Konflikt offen ist.
 */
export function istKonfliktOffen(): boolean {
  return offen;
}
