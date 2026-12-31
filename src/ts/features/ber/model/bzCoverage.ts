import type { IDatenBZ } from '@/types';
import { getBereitschaftsZeitraumDaten } from '.';
import { istGrenze, zerlege } from './bzGrenzen';
import dayjs from '@/shared/lib/date/configDayjs';
import { flushResource } from '@/shared/lib/autosave/autoSave';
import { bereitschaftszeitraumApi } from './backend';

/**
 * @param einsatzStart - Beginn des Einsatzes.
 * @param einsatzEnd - Ende des Einsatzes.
 * @returns `true`, wenn der Einsatz über den 31.12. in das Folgejahr reicht.
 */
export function reichtInsFolgejahr(
  einsatzStart: ReturnType<typeof dayjs>,
  einsatzEnd: ReturnType<typeof dayjs>,
): boolean {
  return einsatzEnd.isAfter(einsatzStart.startOf('year').add(1, 'year'));
}

/**
 * Lädt die Januar-Zeiträume eines Jahres vom Server. Sie dienen nur der Prüfung und kommen in keine Tabelle.
 *
 * @param jahr - Folgejahr.
 * @returns Bereitschaftszeiträume mit Beginn im Januar.
 */
export async function ladeJanuarBz(jahr: number): Promise<IDatenBZ[]> {
  const { data } = await bereitschaftszeitraumApi.loadYear(jahr);
  return data.filter(bz => dayjs(String(bz.Beginn)).month() === 0);
}

/**
 * Zeiträume, gegen die ein Einsatz geprüft wird: alle Monate des geladenen Jahres (ein Einsatz kann über die
 * Monatsgrenze gehen), über Silvester zusätzlich der Januar des Folgejahres.
 *
 * @param einsatzStart - Beginn des Einsatzes.
 * @param einsatzEnd - Ende des Einsatzes.
 * @returns Nicht gelöschte Bereitschaftszeiträume.
 * @throws {Error} Wenn der Januar des Folgejahres nicht geladen werden kann (z. B. offline).
 */
export async function getBzFuerEinsatz(
  einsatzStart: ReturnType<typeof dayjs>,
  einsatzEnd: ReturnType<typeof dayjs>,
): Promise<IDatenBZ[]> {
  const lokal = getBereitschaftsZeitraumDaten(undefined, undefined, { excludeDeleted: true, scope: 'all' });
  if (!reichtInsFolgejahr(einsatzStart, einsatzEnd)) return lokal;
  return [...lokal, ...(await ladeJanuarBz(einsatzEnd.year()))];
}

// ─── Coverage-Typen ──────────────────────────────────────────────────────────

export type BzCoverage =
  // `alle`: lückenlose Kette von `startBz` bis `endBz`; ein Einsatz kann über drei Zeiträume gehen.
  | { kind: 'complete'; startBz: IDatenBZ; endBz: IDatenBZ; alle: IDatenBZ[] }
  // Bei `gap` und `partial` sind `startBz`/`endBz` die Zeiträume am Rand der Lücke.
  | { kind: 'gap'; startBz: IDatenBZ; endBz: IDatenBZ }
  | { kind: 'partial'; startBz: IDatenBZ | undefined; endBz: IDatenBZ | undefined }
  | { kind: 'none' };

export type PartialResolution = { kind: 'extend-end' | 'extend-start'; updatedBz: IDatenBZ; newBzs: IDatenBZ[] };

export type GapResolution =
  | { kind: 'merge'; mergedBz: IDatenBZ; deletedBz: IDatenBZ }
  | { kind: 'boundary'; updatedStartBz: IDatenBZ; updatedEndBz: IDatenBZ; newBzs: IDatenBZ[] };

// ─── Sync-Absicherung ────────────────────────────────────────────────────────

/**
 * Lokal angelegte/geänderte Zeile, die den Server noch nicht erreicht hat (kein `_id` bzw. `__localState`).
 *
 * @param bz - Bereitschaftszeitraum-Zeile.
 * @returns `true`, wenn die Zeile noch nicht auf dem Server ist.
 */
export function isBzUnsynced(bz: IDatenBZ): boolean {
  return !bz._id || bz.__localState === 'modified';
}

/**
 * Erzwingt die Speicherreihenfolge "erst BZ, dann BE" auch für den bisher ungeprüften Fall einer
 * bereits 'complete' Coverage: Ist einer der BZ noch nicht synchronisiert (z.B. direkt
 * nacheinander angelegt: BZ, dann BE), wird sie zuerst gespeichert. `flushResource` wirft nie (Fehler
 * werden intern von AutoSave behandelt/angezeigt, siehe `saveResourceNow`) -- schlägt der Sync
 * dennoch fehl, bleibt die Coverage unverändert und das bestehende Verhalten (BE ohne BZ-Referenz)
 * greift wie bisher. Das Speichern selbst wird dadurch nie blockiert oder fehlschlagen gelassen.
 *
 * @param coverage - Bereits ermittelte Coverage; nur `complete` wird bearbeitet.
 * @param einsatzStart - Beginn des Einsatzes.
 * @param einsatzEnd - Ende des Einsatzes.
 * @returns Ursprüngliche Coverage oder, nach dem Flush, die neu klassifizierte.
 */
export async function ensureCompleteBzSynced(
  coverage: BzCoverage,
  einsatzStart: ReturnType<typeof dayjs>,
  einsatzEnd: ReturnType<typeof dayjs>,
): Promise<BzCoverage> {
  if (coverage.kind !== 'complete') return coverage;
  if (!coverage.alle.some(isBzUnsynced)) return coverage;
  await flushResource('BZ');
  return classifyBzCoverage(await getBzFuerEinsatz(einsatzStart, einsatzEnd), einsatzStart, einsatzEnd);
}

// ─── Coverage-Klassifikation ─────────────────────────────────────────────────

/**
 * Folgt ab `erster` den lückenlos angrenzenden Zeiträumen, bis `erreicht` zutrifft oder keiner mehr folgt.
 *
 * @param bzData - Nicht gelöschte BZ-Zeilen.
 * @param erster - Ausgangszeitraum.
 * @param richtung - `vor`: in Richtung Einsatzende, `zurueck`: in Richtung Einsatzbeginn.
 * @param erreicht - Prüft, ob der zuletzt gefundene Zeitraum weit genug reicht.
 * @returns Kette in Suchreihenfolge, beginnend mit `erster`.
 */
function kette(
  bzData: IDatenBZ[],
  erster: IDatenBZ,
  richtung: 'vor' | 'zurueck',
  erreicht: (bz: IDatenBZ) => boolean,
): IDatenBZ[] {
  const gefunden = [erster];
  let letzter = erster;
  while (!erreicht(letzter)) {
    const naechster = bzData.find(bz => {
      if (gefunden.includes(bz)) return false;
      return richtung === 'vor'
        ? dayjs(String(bz.Beginn)).isSame(dayjs(String(letzter.Ende)))
        : dayjs(String(bz.Ende)).isSame(dayjs(String(letzter.Beginn)));
    });
    if (!naechster) break;
    gefunden.push(naechster);
    letzter = naechster;
  }
  return gefunden;
}

/**
 * Klassifiziert, wie gut die Bereitschaftszeiträume den Einsatz abdecken: ausgehend vom BZ, in dem Start bzw. Ende
 * liegt, werden angrenzende BZ mitgenommen.
 *
 * @param bzData - Nicht gelöschte BZ-Zeilen.
 * @param einsatzStart - Beginn des Einsatzes.
 * @param einsatzEnd - Ende des Einsatzes.
 * @returns `complete` (eine lückenlose Kette deckt den Einsatz), `gap` (beide Seiten gedeckt, dazwischen Lücke), `partial` (nur eine Seite gedeckt) oder `none`.
 */
export function classifyBzCoverage(
  bzData: IDatenBZ[],
  einsatzStart: ReturnType<typeof dayjs>,
  einsatzEnd: ReturnType<typeof dayjs>,
): BzCoverage {
  const ersterBz = bzData.find(bz => {
    const s = dayjs(String(bz.Beginn));
    const e = dayjs(String(bz.Ende));
    // Auf der Grenze zweier BZ zählt der Beginn zum folgenden, das Ende zum vorherigen (wie im Backend).
    return einsatzStart.isSameOrAfter(s) && einsatzStart.isBefore(e);
  });
  const letzterBz = bzData.find(bz => {
    const s = dayjs(String(bz.Beginn));
    const e = dayjs(String(bz.Ende));
    return einsatzEnd.isAfter(s) && einsatzEnd.isSameOrBefore(e);
  });

  const vorwaerts = ersterBz ? kette(bzData, ersterBz, 'vor', bz => !dayjs(String(bz.Ende)).isBefore(einsatzEnd)) : [];
  const startBz = vorwaerts.at(-1);
  if (ersterBz && !dayjs(String(startBz!.Ende)).isBefore(einsatzEnd))
    return { kind: 'complete', startBz: ersterBz, endBz: startBz!, alle: vorwaerts };

  const endBz = letzterBz
    ? kette(bzData, letzterBz, 'zurueck', bz => !dayjs(String(bz.Beginn)).isAfter(einsatzStart)).at(-1)
    : undefined;
  if (!startBz && !endBz) return { kind: 'none' };
  if (startBz && endBz) return { kind: 'gap', startBz, endBz };
  return { kind: 'partial', startBz, endBz };
}

// ─── Gap / Partial-Auflösung ─────────────────────────────────────────────────

/** Neuer Zeitraum ohne Pause über einen Teil aus `zerlege`. */
function neuerBz([von, bis]: [ReturnType<typeof dayjs>, ReturnType<typeof dayjs>]): IDatenBZ {
  return { Beginn: von.toISOString(), Ende: bis.toISOString(), Pause: 0 };
}

/**
 * Schließt die Lücke zwischen zwei Bereitschaftszeiträumen. Kein BZ wird über eine Grenze (08:00, Monatsbeginn)
 * gezogen: liegt ein Rand der Lücke darauf, bleibt dieser BZ unverändert.
 *
 * @param startBz - BZ vor der Lücke.
 * @param endBz - BZ nach der Lücke.
 * @returns `merge`: ohne Grenze in oder an der Lücke reicht ein BZ über beide (Pausen addiert), der andere entfällt.
 * Es bleibt `startBz`, außer nur `endBz` ist schon auf dem Server: dann genügt ein Update statt Anlegen und Löschen.
 * Sonst `boundary`: die BZ rücken bis zur jeweiligen Grenze auf, was dazwischen bleibt, wird neu (`newBzs`).
 * Unveränderte BZ werden als dieselbe Zeile zurückgegeben.
 */
export function resolveGap(startBz: IDatenBZ, endBz: IDatenBZ): GapResolution {
  const von = dayjs(String(startBz.Ende));
  const bis = dayjs(String(endBz.Beginn));
  const teile = zerlege(von, bis);

  if (teile.length === 1 && !istGrenze(von) && !istGrenze(bis)) {
    const Pause = (startBz.Pause ?? 0) + (endBz.Pause ?? 0);
    if (!startBz._id && endBz._id)
      return { kind: 'merge', mergedBz: { ...endBz, Beginn: startBz.Beginn, Pause }, deletedBz: startBz };
    return { kind: 'merge', mergedBz: { ...startBz, Ende: endBz.Ende, Pause }, deletedBz: endBz };
  }

  let updatedStartBz = startBz;
  let updatedEndBz = endBz;
  if (!istGrenze(von)) updatedStartBz = { ...startBz, Ende: teile.shift()![1].toISOString() };
  if (!istGrenze(bis) && teile.length) updatedEndBz = { ...endBz, Beginn: teile.pop()![0].toISOString() };
  return { kind: 'boundary', updatedStartBz, updatedEndBz, newBzs: teile.map(neuerBz) };
}

/**
 * Erweitert den vorhandenen Bereitschaftszeitraum bis zum Einsatzende bzw. rückwärts bis zum Einsatzbeginn, höchstens
 * bis zur nächsten Grenze (08:00, Monatsbeginn).
 *
 * @param coverage - `partial`-Coverage; mindestens eine Seite ist gesetzt.
 * @param einsatzStart - Beginn des Einsatzes.
 * @param einsatzEnd - Ende des Einsatzes.
 * @returns Erweiterter oder unveränderter BZ (`updatedBz`) und je weiterem Abschnitt ein neuer BZ (`newBzs`).
 */
export function resolvePartial(
  coverage: Extract<BzCoverage, { kind: 'partial' }>,
  einsatzStart: ReturnType<typeof dayjs>,
  einsatzEnd: ReturnType<typeof dayjs>,
): PartialResolution {
  if (coverage.startBz) {
    const ende = dayjs(String(coverage.startBz.Ende));
    const teile = zerlege(ende, einsatzEnd);
    const updatedBz = istGrenze(ende)
      ? coverage.startBz
      : { ...coverage.startBz, Ende: teile.shift()![1].toISOString() };
    return { kind: 'extend-end', updatedBz, newBzs: teile.map(neuerBz) };
  }
  const beginn = dayjs(String(coverage.endBz!.Beginn));
  const teile = zerlege(einsatzStart, beginn);
  const updatedBz = istGrenze(beginn) ? coverage.endBz! : { ...coverage.endBz!, Beginn: teile.pop()![0].toISOString() };
  return { kind: 'extend-start', updatedBz, newBzs: teile.map(neuerBz) };
}
