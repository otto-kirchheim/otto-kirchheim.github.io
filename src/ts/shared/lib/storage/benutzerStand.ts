import Storage from './Storage';

/** Angemeldeter Benutzer samt Act-as-Ziel. */
const kennung = (): string =>
  `${Storage.get<string>('Benutzer', { default: '' })}|${Storage.get<string>('actAsUserId', { default: '' })}`;

/**
 * Haelt fest, fuer wen gerade gearbeitet wird. Vor dem Request aufrufen; die zurueckgegebene Pruefung sagt, ob eine
 * spaete Antwort noch in diesen Stand gehoert (Abmelden oder Benutzerwechsel dazwischen).
 *
 * @returns `true`, solange derselbe Benutzer arbeitet.
 */
export function merkeBenutzer(): () => boolean {
  const start = kennung();
  return () => kennung() === start;
}
