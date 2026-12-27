import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { breakingCommitsSeitLetztemRelease, hatInhalt, heute, stempele, unveroeffentlicht } from './changelog';

const args = process.argv.slice(2);
const bumpType = (args.find(arg => !arg.startsWith('--')) ?? 'patch').toLowerCase();
const dryRun = args.includes('--dry-run');
// --preflight: nur Vorbedingungen fuer --commit/--push pruefen (sauberer Tree, Branch `dev`) und ohne Aenderung
// beenden -- in `release:deploy:*` vor `release:check`, damit ein falscher Branch nicht erst nach dem Gate auffaellt.
const preflight = args.includes('--preflight');
const shouldCommit = args.includes('--commit') || args.includes('--push') || preflight;
const shouldPush = args.includes('--push');
const remoteFlagIndex = args.indexOf('--remote');
const remote = remoteFlagIndex >= 0 ? args[remoteFlagIndex + 1] : 'origin';
const validBumpTypes = new Set(['patch', 'minor', 'major']);

if (remoteFlagIndex >= 0 && !remote) {
  console.error('Usage: --remote <name> requires a value.');
  process.exit(1);
}

if (!validBumpTypes.has(bumpType)) {
  console.error(
    'Usage: bun ./scripts/release.ts <patch|minor|major> [--dry-run] [--preflight] [--commit] [--push] [--remote <name>] [--trotzdem]',
  );
  process.exit(1);
}

function runGit(commandArgs: string[]): string {
  return execFileSync('git', commandArgs, { encoding: 'utf8' }).trim();
}

/**
 * Commit/Push des Release-Bumps ohne Husky-Hooks (`HUSKY=0`): `release:check` lief unmittelbar vorher (siehe
 * `release:*`-Scripts). Sonst liefe das volle Gate im pre-push noch einmal -- und zwar in diesem Bun-Prozess, der die
 * `.env` schon geladen hat: `bun test` saehe dann die Entwicklungs-DB statt `.env.test`.
 */
function runGitOhneHooks(commandArgs: string[]): string {
  return execFileSync('git', commandArgs, { encoding: 'utf8', env: { ...process.env, HUSKY: '0' } }).trim();
}

function ensureCleanWorkingTree(): void {
  const status = runGit(['status', '--porcelain']);
  if (status.length === 0) return;

  console.error('Working tree must be clean before running release with --commit/--push.');
  console.error(status);
  process.exit(1);
}

function getCurrentBranch(): string {
  const branch = runGit(['branch', '--show-current']);
  if (!branch) {
    console.error('Cannot determine current git branch for release push.');
    process.exit(1);
  }
  return branch;
}

if (shouldCommit && !dryRun) {
  ensureCleanWorkingTree();
}

/**
 * Versions-Commits nur auf `dev`: von dort uebernimmt `scripts/deploy.sh` nach `main` (mit Versions- und
 * shared-Pin-Pruefung). Auf `main` wuerde der Push direkt den Produktions-Workflow ausloesen, auf einem
 * Feature-Branch laege der Versions-Commit neben dem Release.
 */
const RELEASE_BRANCH = 'dev';
const branch = shouldCommit ? getCurrentBranch() : '';
if (shouldCommit && branch !== RELEASE_BRANCH) {
  console.error(
    `Release-Commits nur auf '${RELEASE_BRANCH}' (aktuell: '${branch}'). Erst 'git checkout ${RELEASE_BRANCH}'.`,
  );
  process.exit(1);
}

/**
 * Changelog-Vorbedingungen (auch im Preflight, damit sie vor dem Gate auffallen): `## Unveroeffentlicht` hat Inhalt, und
 * Breaking Changes (`!` im Betreff, `BREAKING CHANGE` im Body) seit dem letzten Release erzwingen `minor`/`major`.
 */
const changelogPfad = new URL('../CHANGELOG.md', import.meta.url);
const changelogText = readFileSync(changelogPfad, 'utf8');

if (!hatInhalt(changelogText)) {
  console.error(
    'CHANGELOG.md: Abschnitt "Unveröffentlicht" ist leer -- Änderungen werden beim Commit dort eingetragen.',
  );
  if (!dryRun) process.exit(1);
}

if (bumpType === 'patch' && !args.includes('--trotzdem') && process.env.RELEASE_TROTZDEM !== '1') {
  const breaking = breakingCommitsSeitLetztemRelease();
  if (breaking.length > 0) {
    console.error('Breaking Changes seit dem letzten Release, aber Bump "patch":');
    for (const betreff of breaking) console.error(`  - ${betreff}`);
    console.error(
      'Mit "minor" releasen (Neuladen/Datenformat), ggf. MIN_FRONTEND_VERSION im Backend anheben (RELEASE.md, Schritt 5),',
    );
    console.error('oder bewusst mit --trotzdem fortfahren.');
    process.exit(1);
  }
}

if (preflight) {
  console.log(`Release-Vorbedingungen ok (Branch '${branch}').`);
  process.exit(0);
}

const packageJsonPath = new URL('../package.json', import.meta.url);
const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version?: string };
const currentVersion = pkg.version ?? '0.0.0';
let [major, minor, patch] = currentVersion.split('.').map(Number);

if ([major, minor, patch].some(value => Number.isNaN(value))) {
  console.error(`Invalid semantic version in package.json: ${currentVersion}`);
  process.exit(1);
}

if (bumpType === 'major') {
  major += 1;
  minor = 0;
  patch = 0;
} else if (bumpType === 'minor') {
  minor += 1;
  patch = 0;
} else {
  patch += 1;
}

const nextVersion = `${major}.${minor}.${patch}`;
const releaseCommitMessage = `chore(release): bump version to ${nextVersion}`;

if (!dryRun) {
  const gestempelt = stempele(changelogText, nextVersion, heute()); // wirft vor dem Schreiben, nichts bleibt halb fertig
  pkg.version = nextVersion;
  writeFileSync(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`);
  writeFileSync(changelogPfad, gestempelt);
}

console.log(`${dryRun ? 'Preview' : 'Version bumped'} (${bumpType}): ${currentVersion} -> ${nextVersion}`);
console.log(`\nCHANGELOG ${nextVersion}:\n${unveroeffentlicht(changelogText) || '(leer)'}\n`);

if (!shouldCommit) {
  process.exit(0);
}

if (dryRun) {
  console.log(`[dry-run] Would create commit: ${releaseCommitMessage}`);
  if (shouldPush) {
    console.log(`[dry-run] Would push '${branch}' to '${remote}'`);
  }
  process.exit(0);
}

runGit(['add', 'package.json', 'CHANGELOG.md']);
runGitOhneHooks(['commit', '-m', releaseCommitMessage]);
console.log(`Release commit created: ${releaseCommitMessage}`);

if (shouldPush) {
  runGitOhneHooks(['push', remote, branch]);
  console.log(`Release branch pushed: ${remote}/${branch}`);
}
