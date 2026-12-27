/**
 * Changelog je Release: `## Unveröffentlicht` sammelt die Änderungen seit dem letzten Release, das Release-Skript
 * benennt den Abschnitt zu `## X.Y.Z (Datum)` um und legt einen neuen leeren an.
 *
 * Diese Datei liegt gleich in `frontend/`, `backend/` und `shared/` (je `scripts/changelog.ts`), wie die übrigen
 * Release-Skripte. Änderungen immer in allen dreien machen.
 *
 * Aufruf (im Repo-Root): `bun scripts/changelog.ts <befehl>`
 *   show                          Abschnitt `Unveröffentlicht` ausgeben
 *   check                         Exit 0, wenn der Abschnitt Inhalt hat, sonst 1
 *   stamp <version> [--leer]      Abschnitt stempeln (`--leer`: ohne Inhalt trotzdem, mit Hinweiszeile)
 *   notes <version>               Text des Abschnitts `## <version> (…)` (für das GitHub-Release)
 *   has <version>                 Exit 0, wenn `## <version> (…)` existiert, sonst 1
 *   breaking <patch|minor|major> [--trotzdem]   (oder RELEASE_TROTZDEM=1)
 *                                 Exit 1, wenn seit dem letzten Release Breaking Changes vorliegen und der Bump `patch` ist
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const DATEI = 'CHANGELOG.md';
const UEBERSCHRIFT = '## Unveröffentlicht';
const UEBERSCHRIFT_RE = /^## Unver(?:ö|oe)ffentlicht\s*$/;
const KEINE_AENDERUNGEN = '- Keine fachlichen Änderungen.';

interface Abschnitt {
  /** Index der Überschrift in `zeilen`. */
  start: number;
  /** Index der nächsten `## `-Überschrift (oder `zeilen.length`). */
  ende: number;
}

function zeilenVon(text: string): string[] {
  return text.split('\n');
}

function findeAbschnitt(zeilen: string[], passt: (zeile: string) => boolean): Abschnitt | null {
  const start = zeilen.findIndex(passt);
  if (start < 0) return null;
  let ende = zeilen.findIndex((zeile, index) => index > start && zeile.startsWith('## '));
  if (ende < 0) ende = zeilen.length;
  return { start, ende };
}

function rumpf(zeilen: string[], abschnitt: Abschnitt): string {
  return zeilen
    .slice(abschnitt.start + 1, abschnitt.ende)
    .join('\n')
    .trim();
}

/** Text unter `## Unveröffentlicht` (ohne Überschrift), leer wenn der Abschnitt fehlt. */
export function unveroeffentlicht(text: string): string {
  const zeilen = zeilenVon(text);
  const abschnitt = findeAbschnitt(zeilen, zeile => UEBERSCHRIFT_RE.test(zeile));
  return abschnitt ? rumpf(zeilen, abschnitt) : '';
}

/** `true`, wenn unter `## Unveröffentlicht` mindestens ein Listenpunkt steht. */
export function hatInhalt(text: string): boolean {
  return unveroeffentlicht(text)
    .split('\n')
    .some(zeile => zeile.trimStart().startsWith('- '));
}

/** `true`, wenn `## <version> (…)` im Changelog steht. */
export function hatRelease(text: string, version: string): boolean {
  return zeilenVon(text).some(zeile => zeile.startsWith(`## ${version} (`));
}

/** Text des Abschnitts `## <version> (…)` ohne Überschrift, leer wenn er fehlt. */
export function notizen(text: string, version: string): string {
  const zeilen = zeilenVon(text);
  const abschnitt = findeAbschnitt(zeilen, zeile => zeile.startsWith(`## ${version} (`));
  return abschnitt ? rumpf(zeilen, abschnitt) : '';
}

/**
 * Benennt `## Unveröffentlicht` zu `## <version> (<datum>)` um und legt darüber einen neuen leeren Abschnitt an.
 *
 * @param text - Inhalt von `CHANGELOG.md`.
 * @param version - Neue Version, z. B. `3.2.0`.
 * @param datum - Datum als `YYYY-MM-DD`.
 * @param leerErlaubt - Ohne Inhalt statt Fehler die Zeile "Keine fachlichen Änderungen" einsetzen.
 * @throws Wenn der Abschnitt fehlt, leer ist (ohne `leerErlaubt`) oder `<version>` schon vorkommt.
 */
export function stempele(text: string, version: string, datum: string, leerErlaubt = false): string {
  if (hatRelease(text, version)) throw new Error(`Version ${version} steht schon im Changelog.`);
  const zeilen = zeilenVon(text);
  const abschnitt = findeAbschnitt(zeilen, zeile => UEBERSCHRIFT_RE.test(zeile));
  if (!abschnitt) throw new Error(`Abschnitt "${UEBERSCHRIFT}" fehlt in ${DATEI}.`);
  const inhalt = hatInhalt(text);
  if (!inhalt && !leerErlaubt) {
    throw new Error(`Abschnitt "${UEBERSCHRIFT}" in ${DATEI} ist leer: Änderungen beim Commit eintragen.`);
  }
  const alterRumpf = rumpf(zeilen, abschnitt);
  const neuerRumpf = inhalt ? alterRumpf : `${alterRumpf ? `${alterRumpf}\n\n` : ''}${KEINE_AENDERUNGEN}`;
  const davor = zeilen.slice(0, abschnitt.start);
  const danach = zeilen.slice(abschnitt.ende);
  const neu = [...davor, UEBERSCHRIFT, '', `## ${version} (${datum})`, '', neuerRumpf, ''];
  return `${[...neu, ...danach]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`;
}

/** Zeilen `type(scope)!:` im Betreff oder `BREAKING CHANGE` im Body. */
export function istBreaking(nachricht: string): boolean {
  const [betreff = '', ...rest] = nachricht.split('\n');
  return /^\w+(\([^)]*\))?!:/.test(betreff) || rest.some(zeile => /^BREAKING[ -]CHANGE:/.test(zeile));
}

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

/** Betreffzeilen der Breaking-Commits seit dem letzten `chore(release): bump version to …`-Commit. */
export function breakingCommitsSeitLetztemRelease(): string[] {
  const letzter = git(['log', '-1', '--format=%H', '--grep=^chore(release): bump version to']);
  const bereich = letzter ? [`${letzter}..HEAD`] : ['HEAD'];
  const roh = git(['log', '--format=%B%x1e', ...bereich]);
  return roh
    .split('\x1e')
    .map(nachricht => nachricht.trim())
    .filter(nachricht => nachricht && istBreaking(nachricht))
    .map(nachricht => nachricht.split('\n')[0] ?? '');
}

export function heute(): string {
  return new Date().toLocaleDateString('sv-SE');
}

function lies(): string {
  return readFileSync(DATEI, 'utf8');
}

function befehl(args: string[]): number {
  const [name, wert] = args;
  switch (name) {
    case 'show': {
      console.log(unveroeffentlicht(lies()) || '(leer)');
      return 0;
    }
    case 'check':
      return hatInhalt(lies()) ? 0 : 1;
    case 'has':
      return wert && hatRelease(lies(), wert) ? 0 : 1;
    case 'notes': {
      const text = wert ? notizen(lies(), wert) : '';
      if (!text) {
        console.error(`Kein Abschnitt für ${wert ?? '(Version fehlt)'} in ${DATEI}.`);
        return 1;
      }
      console.log(text);
      return 0;
    }
    case 'stamp': {
      if (!wert) throw new Error('Usage: stamp <version> [--leer]');
      writeFileSync(DATEI, stempele(lies(), wert, heute(), args.includes('--leer')));
      console.log(`${DATEI}: ## ${wert} (${heute()}) gesetzt.`);
      return 0;
    }
    case 'breaking': {
      if (wert !== 'patch' && wert !== 'minor' && wert !== 'major')
        throw new Error('Usage: breaking <patch|minor|major>');
      if (wert !== 'patch' || args.includes('--trotzdem') || process.env.RELEASE_TROTZDEM === '1') return 0;
      const treffer = breakingCommitsSeitLetztemRelease();
      if (treffer.length === 0) return 0;
      console.error('Breaking Changes seit dem letzten Release, aber Bump "patch":');
      for (const betreff of treffer) console.error(`  - ${betreff}`);
      console.error('Mit "minor" releasen (Neuladen/Datenformat) und ggf. MIN_FRONTEND_VERSION im Backend anheben,');
      console.error('oder bewusst mit --trotzdem fortfahren.');
      return 1;
    }
    default:
      console.error('Usage: bun scripts/changelog.ts <show|check|has|notes|stamp|breaking> […]');
      return 2;
  }
}

if (import.meta.main) {
  try {
    process.exit(befehl(process.argv.slice(2)));
  } catch (fehler) {
    console.error(fehler instanceof Error ? fehler.message : String(fehler));
    process.exit(1);
  }
}
