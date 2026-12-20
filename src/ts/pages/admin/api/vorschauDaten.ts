import { featureRegistry } from '@/shared/lib/feature';
import type { FeatureResourceKey } from '@/shared/lib/feature';
import { apiFetch } from '@/shared/api/apiFetchHelper';
import { vorgabenApi } from '@/shared/api/dataApi';
import { type BackendUserProfile, userProfileFromBackend } from '@/shared/lib/ressource/fieldMapper';
import { baueBasisDaten, vorgabenGeldImMonat } from '@/shared/lib/pdf/basisDaten';
import type { Daten } from '@otto-kirchheim/nebengeld-shared';
import { fetchAdminResource } from './api';

/**
 * Admin-Endpunkt je Ressource (`GET admin/<endpunkt>?userId=`). Entspricht `endpoint` in `pages/admin/features/<id>/index.ts`;
 * dort ist die Ressource über die Beschriftung, nicht den Schlüssel, benannt.
 */
const ADMIN_ENDPUNKT: Record<FeatureResourceKey, string> = {
  BZ: 'bereitschaftszeitraeume',
  BE: 'bereitschaftseinsaetze',
  EWT: 'einsatzwechseltaetigkeiten',
  N: 'nebengeld',
  EA: 'entgeltausgleich',
};

/** Seitengröße der Admin-API (Obergrenze 200, `parsePage` im Backend). */
const SEITE = 200;

/** Ergebnis des Ladens: Daten für `build()` und die Zahl der Einträge im Monat (Hinweis bei leerem Monat). */
interface BenutzerPdfDaten {
  daten: Daten;
  /** Zeilen in `Daten.*` (alle Tabellen des Formulars) im gewählten Monat. */
  zeilen: number;
}

/**
 * Lädt alle Dokumente einer Ressource eines Benutzers im Jahr (seitenweise) und mappt sie ins Frontend-Format.
 *
 * @param key - Ressourcen-Schlüssel.
 * @param userId - Id des Benutzers.
 * @param jahr - Jahr.
 * @param fromBackend - Mapper Backend-Dokument -> Frontend-Zeile (`meta.resources[].api.fromBackend`).
 * @returns Frontend-Zeilen; nicht mappbare Dokumente fehlen (wie beim normalen Laden).
 * @throws {Error} Bei Netz- oder Berechtigungsfehlern der Admin-API.
 */
async function ladeRessource(
  key: FeatureResourceKey,
  userId: string,
  jahr: number,
  fromBackend: (doc: unknown) => unknown,
): Promise<unknown[]> {
  const dokumente: unknown[] = [];
  for (let seite = 1; ; seite++) {
    const antwort = await fetchAdminResource(ADMIN_ENDPUNKT[key], { page: seite, limit: SEITE, userId, jahr });
    dokumente.push(...antwort.data);
    if (antwort.data.length === 0 || seite * SEITE >= antwort.total) break;
  }
  const zeilen: unknown[] = [];
  for (const doc of sortiereDokumente(dokumente)) {
    try {
      zeilen.push(fromBackend(doc));
    } catch {
      // Unvollständiges Dokument: wie im normalen Laden überspringen.
    }
  }
  return zeilen;
}

/**
 * Bringt die Dokumente der Admin-API in die Reihenfolge des normalen Ladens: die Admin-API sortiert nach `createdAt`
 * absteigend, der normale Weg nach `Tag` (bzw. `Beginn` bei Bereitschaftszeiträumen) aufsteigend. `_id` entscheidet bei
 * Gleichstand, damit die Reihenfolge über die Seiten hinweg stabil bleibt.
 *
 * @param dokumente - Backend-Dokumente.
 * @returns Neue, sortierte Liste.
 */
function sortiereDokumente(dokumente: unknown[]): unknown[] {
  const feld = (doc: unknown, name: string): unknown =>
    typeof doc === 'object' && doc !== null ? (doc as Record<string, unknown>)[name] : undefined;
  const vergleiche = (a: unknown, b: unknown): number => {
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    if (a === undefined || a === null) return b === undefined || b === null ? 0 : -1;
    if (b === undefined || b === null) return 1;
    return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  };
  return [...dokumente].sort(
    (a, b) =>
      vergleiche(feld(a, 'Tag'), feld(b, 'Tag')) ||
      vergleiche(feld(a, 'Beginn'), feld(b, 'Beginn')) ||
      vergleiche(feld(a, '_id'), feld(b, '_id')),
  );
}

/**
 * Zählt die Zeilen aller Tabellen in `Daten.*` (Arrays unter `Daten`).
 *
 * @param daten - PDF-Daten.
 * @returns Anzahl der Zeilen.
 */
function zaehleZeilen(daten: Record<string, unknown>): number {
  const nutz = daten.Daten;
  if (typeof nutz !== 'object' || nutz === null) return 0;
  return Object.values(nutz).reduce<number>((summe, wert) => summe + (Array.isArray(wert) ? wert.length : 0), 0);
}

/**
 * Baut die PDF-Daten eines Formulars aus den Daten eines anderen Benutzers (Editor-Vorschau, nur Super-Admin: die
 * Admin-API verweigert sonst). Läuft über denselben Datenaufbau wie der Download (`baueDaten` des Features), nur mit
 * fremden Zeilen statt der Tabellen im Tab. Schreibt nichts.
 *
 * @param userId - Id des Benutzers.
 * @param formular - Formular-Code (`meta.pdf.formular`).
 * @param monat - Monat (1-12).
 * @param jahr - Jahr.
 * @returns Daten und Zahl der Zeilen im Monat.
 * @throws {Error} Wenn kein Feature das Formular anmeldet oder die API einen Fehler meldet.
 */
export async function ladeBenutzerPdfDaten(
  userId: string,
  formular: string,
  monat: number,
  jahr: number,
): Promise<BenutzerPdfDaten> {
  const meta = featureRegistry.metas().find(m => m.pdf?.formular === formular);
  if (!meta) throw new Error(`Kein Feature für das Formular „${formular}“`);

  const [profil, vorgabenGeldJahr, datenTeil, pdfTeil, ressourcen] = await Promise.all([
    apiFetch<undefined, BackendUserProfile>(`user-profiles/user/${encodeURIComponent(userId)}`),
    vorgabenApi.getByYear(jahr),
    featureRegistry.load(meta.id, 'data'),
    featureRegistry.load(meta.id, 'pdf'),
    Promise.all(
      meta.resources.map(async r => [r.key, await ladeRessource(r.key, userId, jahr, r.api.fromBackend)] as const),
    ),
  ]);

  const tabellen: Partial<Record<FeatureResourceKey, unknown[]>> = {};
  for (const [key, zeilen] of ressourcen) tabellen[key] = datenTeil.tableRows[key]?.(zeilen) ?? zeilen;

  const vorgabenU = userProfileFromBackend(profil);
  const vorgabenGeld = vorgabenGeldImMonat(vorgabenGeldJahr, monat);
  const daten = {
    ...baueBasisDaten(vorgabenU, vorgabenGeld, monat, jahr),
    ...pdfTeil.baueDaten({ monat, jahr, vorgabenU, vorgabenGeld, tabellen }),
  };
  return { daten: daten as Daten, zeilen: zaehleZeilen(daten) };
}

/** Benutzer für die Auswahl der Vorschau. */
export interface VorschauBenutzer {
  _id: string;
  userName: string;
}

/**
 * Lädt die Benutzer für die Auswahl der Vorschau (`GET users`), nach Benutzername sortiert.
 *
 * @returns Benutzer; leer, wenn die API keine liefert.
 * @throws {Error} Bei Netz- oder Berechtigungsfehlern.
 */
export async function ladeVorschauBenutzer(): Promise<VorschauBenutzer[]> {
  const benutzer = await apiFetch<undefined, VorschauBenutzer[]>('users');
  return (benutzer ?? [])
    .map(({ _id, userName }) => ({ _id, userName }))
    .sort((a, b) => a.userName.localeCompare(b.userName, 'de'));
}
