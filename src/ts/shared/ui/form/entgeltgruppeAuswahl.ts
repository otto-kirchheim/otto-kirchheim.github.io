import { ENTGELTGRUPPEN } from '@otto-kirchheim/nebengeld-shared';

/**
 * Serien-Schlüssel, die angeboten werden: die gewünschte Serie, sonst alle.
 *
 * @param serie - Erste Ziffer der gewünschten Serie oder `undefined`.
 * @returns Serien-Schlüssel aus `ENTGELTGRUPPEN`.
 */
export const angebotenSerien = (serie: string | undefined): string[] =>
  serie && ENTGELTGRUPPEN[serie] ? [serie] : Object.keys(ENTGELTGRUPPEN);

/**
 * Setzt den Wert eines Entgeltgruppen-`<select>` von außen (Einstellungen: Felder werden per `querySelector` befüllt).
 * Ein Wert außerhalb der Liste (Altbestand, z. B. „EG 5“) wird als Option in der `altwertPlatz`-Gruppe ergänzt, damit
 * er beim Speichern nicht zu `''` wird. Fehlt die Gruppe, bleibt es beim normalen `value`-Setzen.
 *
 * @param select - Auswahlfeld mit `EntgeltgruppeOptionen` (`altwertPlatz`).
 * @param wert - Gespeicherte Entgeltgruppe; leer wählt die leere Option.
 */
export function setzeEntgeltgruppeWert(select: HTMLSelectElement, wert: string): void {
  const vorhanden = [...select.options].some(option => option.value === wert);
  if (wert && !vorhanden) {
    const platz = select.querySelector('optgroup[data-altwert]');
    if (platz) {
      const option = document.createElement('option');
      option.value = wert;
      option.textContent = wert;
      platz.replaceChildren(option);
    }
  }
  select.value = wert;
}

/**
 * Entgeltgruppen als flache Optionsliste für `MySelect` (Modals). Ein Altwert ausserhalb der Liste (andere Serie oder
 * Freitext aus der Zeit vor der Auswahl) steht vorn, damit er beim Bearbeiten nicht verloren geht. Die leere/Platzhalter-Option
 * fügt der Aufrufer an.
 *
 * @param serie - Nur diese Serie anbieten; ohne Angabe alle Serien.
 * @param aktuell - Aktuell gespeicherter Wert der Zeile.
 * @returns Optionen im Format von `MySelect`.
 */
export function entgeltgruppeOptionsListe(
  serie: string | undefined,
  aktuell: string | undefined,
): { value: string; text: string }[] {
  const werte = angebotenSerien(serie).flatMap(s => ENTGELTGRUPPEN[s]);
  const alt = aktuell && !werte.includes(aktuell) ? [aktuell] : [];
  return [...alt, ...werte].map(wert => ({ value: wert, text: wert }));
}
