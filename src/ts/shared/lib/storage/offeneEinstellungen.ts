import Storage from './Storage';

/**
 * Merker für Einstellungen (`VorgabenU`), die nur lokal gespeichert sind. Der Wert ist der lokale Zeitstempel vor der
 * ersten offenen Änderung: Ist der Server-Stand neuer, hat sich das Profil dort inzwischen auch geändert.
 *
 * Gesetzt wird er nur bei Änderungen durch den Benutzer, nicht in `Storage.set` -- auch das Laden schreibt `VorgabenU`.
 */

/**
 * Merkt eine lokale Änderung vor. Ein bestehender Merker behält seinen Stand.
 *
 * @param standVorAenderung - Zeitstempel von `VorgabenU` vor der Änderung.
 */
export function markiereEinstellungenOffen(standVorAenderung = Storage.getTimestamp('VorgabenU')): void {
  if (!Storage.check('VorgabenUOffen')) Storage.set('VorgabenUOffen', standVorAenderung);
}

/** @returns Stand vor der ersten offenen Änderung, `null` ohne offene Änderung. */
export function einstellungenOffenSeit(): number | null {
  return Storage.check('VorgabenUOffen') ? Storage.get<number>('VorgabenUOffen', true) : null;
}

/** Verwirft den Merker: Die Änderung ist auf dem Server oder wurde verworfen. */
export function vergissOffeneEinstellungen(): void {
  Storage.remove('VorgabenUOffen');
}
