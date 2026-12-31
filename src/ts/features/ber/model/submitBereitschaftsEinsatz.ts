import { LreType } from '@otto-kirchheim/nebengeld-shared';
import { v4 as uuidv4 } from 'uuid';
import { bereitschaftszeitraumApi } from './backend';
import { calculateBereitschaftsZeiten, getBereitschaftsZeitraumDaten, persistBereitschaftsEinsatzTableData } from '.';
import {
  classifyBzCoverage,
  ensureCompleteBzSynced,
  getBzFuerEinsatz,
  ladeJanuarBz,
  reichtInsFolgejahr,
  resolveGap,
  resolvePartial,
  type BzCoverage,
} from './bzCoverage';
import { zerlege } from './bzGrenzen';
import { hasConflictingLre1, hasLre12TooClose, hasOverlap } from './bereitschaftsEinsatzPruefungen';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';
import type { CustomHTMLTableElement, IDatenBE, IDatenBZ } from '@/types';
import { default as Storage } from '@/shared/lib/storage/Storage';
import { merkeBenutzer } from '@/shared/lib/storage/benutzerStand';
import { default as clearLoading } from '@/shared/ui/button-loading/clearLoading';
import { default as setLoading } from '@/shared/ui/button-loading/setLoading';
import dayjs from '@/shared/lib/date/configDayjs';
import { getMonatFromBZ } from './monat';
import istTelefonLre from './istTelefonLre';
import { flushResource } from '@/shared/lib/autosave/autoSave';

// ─── Submit-Hilfsfunktionen ──────────────────────────────────────────────────

/**
 * Bricht den Submit ab: beendet den Lade-Zustand des Buttons `btnESE` und zeigt eine Snackbar.
 *
 * @param message - Text der Meldung (wird mit "Bereitschaft" als Titel gerendert).
 * @param status - Snackbar-Status.
 * @param timeout - Anzeigedauer in ms.
 * @returns Immer `false`, damit Aufrufer direkt `return failWith(...)` schreiben können.
 */
function failWith(message: string, status: 'warning' | 'error' = 'warning', timeout = 4000): false {
  clearLoading('btnESE');
  createSnackBar({ message: `Bereitschaft<br/>${message}`, status, timeout, fixed: true });
  return false;
}

const COVERAGE_WARNING: Record<'none' | 'gap' | 'partial', string> = {
  none: 'Kein passender Bereitschaftszeitraum gefunden.<br/>Bitte zuerst einen Zeitraum über "Bereitschaftszeitraum hinzufügen" anlegen oder "Bereitschaftszeitraum für diesen Einsatz anlegen?" aktivieren.',
  gap: 'Der Einsatz liegt in einer Lücke zwischen zwei Bereitschaftszeiträumen.<br/>Bitte "Bereitschaftszeitraum für diesen Einsatz anlegen?" aktivieren.',
  partial:
    'Bereitschaftszeitraum nur teilweise vorhanden.<br/>Bitte "Bereitschaftszeitraum für diesen Einsatz anlegen?" aktivieren.',
};

const COVERAGE_FINAL_WARNING: Record<'gap' | 'partial' | 'none', string> = {
  gap: 'Die Lücke zwischen den Bereitschaftszeiträumen konnte nicht geschlossen werden.',
  partial: 'Bereitschaftszeitraum konnte nicht vollständig angelegt werden.',
  none: 'Kein passender Bereitschaftszeitraum gefunden.<br/>Bitte zuerst einen Zeitraum über "Bereitschaftszeitraum hinzufügen" anlegen.',
};

/**
 * Lädt die BZ-Tabelle aus dem Storage neu und filtert sie auf den angegebenen Monat.
 *
 * @param tableBZ - BZ-Tabellenelement.
 * @param monat - Monat (1-12), auf den die Tabelle gefiltert wird.
 */
function reloadBzTable(tableBZ: CustomHTMLTableElement<IDatenBZ>, monat: number): void {
  tableBZ.instance.rows.load(getBereitschaftsZeitraumDaten(undefined, undefined, { scope: 'all' }));
  tableBZ.instance.rows.setFilter(row => getMonatFromBZ(row) === monat);
}

// ─── Coverage-Handler ────────────────────────────────────────────────────────

/**
 * Ist `bz` dieselbe Zeile wie `original`? Ungesendete Zeilen haben keine `_id`, `undefined === undefined` träfe sie
 * alle. Dann zählt der Zeitraum: Bereitschaftszeiträume überschneiden sich nicht.
 */
function istSelbeZeile(bz: IDatenBZ, original: IDatenBZ): boolean {
  if (original._id) return bz._id === original._id;
  return !bz._id && bz.__localState !== 'deleted' && bz.Beginn === original.Beginn && bz.Ende === original.Ende;
}

/**
 * Merkt eine gesendete Zeile als geändert vor, auch im Storage: sonst wäre die Änderung nach einem Neuladen ohne
 * Verbindung verloren. Ungesendete Zeilen bleiben `new`.
 */
function vorgemerkt(bz: IDatenBZ): IDatenBZ {
  return bz._id ? { ...bz, __localState: 'modified' } : bz;
}

/**
 * Stellt die Verweise der Einsätze auf den entfallenen BZ um. Der Server tut dasselbe beim Speichern der BZ,
 * deshalb gelten die Zeilen nicht als geändert.
 *
 * @param vonId - Entfallender BZ.
 * @param nachId - BZ, der ihn ersetzt.
 * @param tableBE - BE-Tabellenelement.
 */
function haengeEinsaetzeUm(vonId: string, nachId: string, tableBE: CustomHTMLTableElement<IDatenBE>): void {
  const umgehaengt = (be: IDatenBE): IDatenBE | null => {
    if (!be.Bereitschaftszeitraum?.includes(vonId)) return null;
    const ids = be.Bereitschaftszeitraum.map(id => (id === vonId ? nachId : id));
    return { ...be, Bereitschaftszeitraum: [...new Set(ids)] };
  };
  Storage.set(
    'dataBE',
    Storage.get<IDatenBE[]>('dataBE', { default: [] }).map(be => umgehaengt(be) ?? be),
  );
  tableBE.instance.rows.syncCellsSilently(row => umgehaengt(row.cells));
}

/**
 * Schließt eine Lücke zwischen zwei Bereitschaftszeiträumen in Storage und Tabelle (bis zu den Grenzen aufrücken oder verschmelzen). Geänderte und entfallende BZ-Zeilen werden vorgemerkt; das Speichern übernimmt der Aufrufer.
 *
 * @param coverage - `gap`-Coverage.
 * @param tableBZ - BZ-Tabellenelement.
 * @param tableBE - BE-Tabellenelement (Verweise auf einen entfallenen BZ werden umgestellt).
 * @param monat - Monat (1-12) des Einsatzes.
 * @param savedData - Alle BZ-Zeilen aus dem Storage (die Lücke kann über den Monatswechsel gehen).
 */
function handleGap(
  coverage: Extract<BzCoverage, { kind: 'gap' }>,
  tableBZ: CustomHTMLTableElement<IDatenBZ>,
  tableBE: CustomHTMLTableElement<IDatenBE>,
  monat: number,
  savedData: IDatenBZ[],
): void {
  const resolution = resolveGap(coverage.startBz, coverage.endBz);

  if (resolution.kind === 'merge') {
    const { mergedBz, deletedBz } = resolution;
    const entfaellt = deletedBz === coverage.startBz ? coverage.startBz : coverage.endBz;
    const bleibt = entfaellt === coverage.startBz ? coverage.endBz : coverage.startBz;
    Storage.set(
      'dataBZ',
      savedData.flatMap((bz): IDatenBZ[] => {
        if (istSelbeZeile(bz, bleibt)) return [vorgemerkt(mergedBz)];
        if (!istSelbeZeile(bz, entfaellt)) return [bz];
        // Als Löschung vormerken: nur so erfährt der Server davon.
        return bz._id ? [{ ...bz, __localState: 'deleted' }] : [];
      }),
    );
    if (deletedBz._id && mergedBz._id) haengeEinsaetzeUm(deletedBz._id, mergedBz._id, tableBE);
  } else {
    const { updatedStartBz, updatedEndBz, newBzs } = resolution;
    Storage.set('dataBZ', [
      ...savedData.map(bz => {
        // Liegt der Rand schon auf einer Grenze, bleibt die Zeile, wie sie ist.
        if (istSelbeZeile(bz, coverage.startBz))
          return updatedStartBz === coverage.startBz ? bz : vorgemerkt(updatedStartBz);
        if (istSelbeZeile(bz, coverage.endBz)) return updatedEndBz === coverage.endBz ? bz : vorgemerkt(updatedEndBz);
        return bz;
      }),
      ...newBzs,
    ]);
  }
  reloadBzTable(tableBZ, monat);

  createSnackBar({
    message: 'Bereitschaft<br/>Bereitschaftszeitraum angepasst',
    status: 'success',
    timeout: 3000,
    fixed: true,
  });
}

/**
 * Erweitert einen teilweise passenden Bereitschaftszeitraum (ggf. mit neuen Anschluss-BZ) in Storage und Tabelle und merkt ihn als geändert vor.
 *
 * @param coverage - `partial`-Coverage.
 * @param einsatzStart - Beginn des Einsatzes.
 * @param einsatzEnd - Ende des Einsatzes.
 * @param tableBZ - BZ-Tabellenelement.
 * @param monat - Monat (1-12) des Einsatzes.
 * @param savedData - Alle BZ-Zeilen aus dem Storage.
 */
function handlePartial(
  coverage: Extract<BzCoverage, { kind: 'partial' }>,
  einsatzStart: ReturnType<typeof dayjs>,
  einsatzEnd: ReturnType<typeof dayjs>,
  tableBZ: CustomHTMLTableElement<IDatenBZ>,
  monat: number,
  savedData: IDatenBZ[],
): void {
  const resolution = resolvePartial(coverage, einsatzStart, einsatzEnd);
  const original = (coverage.startBz ?? coverage.endBz)!;
  const geaendert = resolution.updatedBz !== original;
  Storage.set('dataBZ', [
    ...savedData.map(bz => (geaendert && istSelbeZeile(bz, original) ? vorgemerkt(resolution.updatedBz) : bz)),
    ...resolution.newBzs,
  ]);
  reloadBzTable(tableBZ, monat);
  createSnackBar({
    message: 'Bereitschaft<br/>Bereitschaftszeitraum erweitert',
    status: 'success',
    timeout: 3000,
    fixed: true,
  });
}

/**
 * Legt für einen Einsatz ohne passenden Bereitschaftszeitraum einen neuen BZ über die Einsatzdauer an (ohne Nacht/Spät/Sonder).
 * Ohne berechnetes Ergebnis (z. B. BZ bereits vorhanden) passiert nichts.
 *
 * @param einsatzStart - Beginn des Einsatzes.
 * @param einsatzEnd - Ende des Einsatzes.
 * @param tableBZ - BZ-Tabellenelement.
 * @param monat - Monat (1-12) des Einsatzes.
 * @param savedData - Alle BZ-Zeilen aus dem Storage: der Einsatz kann in den Folgemonat reichen.
 */
function handleNone(
  einsatzStart: ReturnType<typeof dayjs>,
  einsatzEnd: ReturnType<typeof dayjs>,
  tableBZ: CustomHTMLTableElement<IDatenBZ>,
  monat: number,
  savedData: IDatenBZ[],
): void {
  const data = calculateBereitschaftsZeiten(
    einsatzStart,
    einsatzEnd,
    einsatzEnd,
    einsatzEnd,
    false,
    false,
    false,
    // Gelöschte Zeilen decken nichts ab; sie bleiben nur vorgemerkt.
    savedData.filter(bz => bz.__localState !== 'deleted'),
  );
  if (!data) return;
  Storage.set('dataBZ', [...savedData.filter(bz => bz.__localState === 'deleted'), ...data]);
  reloadBzTable(tableBZ, monat);
  createSnackBar({
    message: 'Bereitschaft<br/>Neuer Zeitraum hinzugefügt',
    status: 'success',
    timeout: 3000,
    fixed: true,
  });
}

/**
 * Legt den Januar-Anteil eines Silvester-Einsatzes direkt auf dem Server an; er gehört ins Folgejahr und damit
 * weder in den Storage noch in die Tabelle des geladenen Jahres. Auch er wird an 08:00 geschnitten; schon abgedeckte
 * Abschnitte bleiben aus.
 *
 * @param grenze - 01.01. 00:00 des Folgejahres.
 * @param einsatzEnd - Ende des Einsatzes.
 * @param derselbeBenutzer - Prüfung aus `merkeBenutzer`; nach einem Benutzerwechsel wird nichts angelegt.
 * @throws {Error} Wenn ein Januar-Zeitraum nur teilweise passt oder der Server ablehnt.
 */
async function legeJanuarBzAn(
  grenze: ReturnType<typeof dayjs>,
  einsatzEnd: ReturnType<typeof dayjs>,
  derselbeBenutzer: () => boolean,
): Promise<void> {
  const januar = await ladeJanuarBz(grenze.year());
  if (!derselbeBenutzer()) return;
  const fehlend = zerlege(grenze, einsatzEnd).filter(
    ([von, bis]) => classifyBzCoverage(januar, von, bis).kind !== 'complete',
  );
  const teilweise = fehlend.some(([von, bis]) =>
    januar.some(bz => dayjs(String(bz.Beginn)).isBefore(bis) && dayjs(String(bz.Ende)).isAfter(von)),
  );
  if (teilweise) throw new Error(`Bitte zuerst den Zeitraum im Januar ${grenze.year()} anpassen.`);
  if (!fehlend.length) return;

  const neu = fehlend.map(([von, bis]) => ({
    Beginn: von.toISOString(),
    Ende: bis.toISOString(),
    Pause: 0,
    clientRequestId: uuidv4(),
  }));
  const result = await bereitschaftszeitraumApi.bulk({ create: neu, update: [], delete: [] }, 1, grenze.year());
  if (result.errors.length) throw new Error(result.errors[0].message);
}

// ─── Submit ──────────────────────────────────────────────────────────────────

/**
 * Validiert und speichert einen Bereitschaftseinsatz. Der Einsatz braucht einen passenden Bereitschaftszeitraum; nur mit `#berZeit` wird ein fehlender BZ angelegt bzw. angepasst und vor dem BE gespeichert.
 * Weitere Prüfungen: keine Überschneidung, höchstens ein LRE 1 je Bereitschaftstag, 10 Minuten Abstand nach LRE 1/2.
 *
 * @param $modal - Modal mit den Eingabefeldern (`#Datum`, `#SAPNR`, `#ZeitVon`, `#ZeitBis`, `#LRE`, `#privatkm`, `#berZeit`).
 * @param tableBE - BE-Tabellenelement, dem der Einsatz hinzugefügt wird.
 * @param tableBZ - BZ-Tabellenelement (für automatisch angelegte/angepasste Zeiträume).
 * @returns `true`, wenn der Einsatz hinzugefügt wurde; `false` nach einer Validierungs-Snackbar oder wenn
 * währenddessen abgemeldet bzw. der Benutzer gewechselt wurde.
 * @throws {Error} Wenn ein Eingabefeld fehlt oder der LRE-Wert unbekannt ist.
 */
export default async function submitBereitschaftsEinsatz(
  $modal: HTMLDivElement,
  tableBE: CustomHTMLTableElement<IDatenBE>,
  tableBZ: CustomHTMLTableElement<IDatenBZ>,
): Promise<boolean> {
  setLoading('btnESE');
  const derselbeBenutzer = merkeBenutzer();
  /** Abgemeldet oder Benutzer gewechselt: beendet den Lade-Zustand, ohne etwas zu schreiben. */
  const verwerfen = (): false => {
    clearLoading('btnESE');
    return false;
  };

  const datumInput = $modal.querySelector<HTMLInputElement>('#Datum');
  const sapnrInput = $modal.querySelector<HTMLInputElement>('#SAPNR');
  const vonInput = $modal.querySelector<HTMLInputElement>('#ZeitVon');
  const bisInput = $modal.querySelector<HTMLInputElement>('#ZeitBis');
  const lreSelect = $modal.querySelector<HTMLSelectElement>('#LRE');
  const privatkmInput = $modal.querySelector<HTMLInputElement>('#privatkm');
  const berZeitInput = $modal.querySelector<HTMLInputElement>('#berZeit');

  if (!datumInput || !sapnrInput || !vonInput || !bisInput || !lreSelect || !privatkmInput || !berZeitInput)
    throw new Error('Input Element nicht gefunden');

  const Tag = datumInput.value;

  if (!(Object.values(LreType) as string[]).includes(lreSelect.value)) throw new Error('LRE unbekannt');

  if (vonInput.value === bisInput.value) return failWith('Beginn und Ende dürfen nicht identisch sein.');

  const daten: IDatenBE = {
    Tag: dayjs(Tag).format('DD.MM.YYYY'),
    Auftragsnummer: sapnrInput.value,
    Beginn: vonInput.value,
    Ende: bisInput.value,
    LRE: lreSelect.value as IDatenBE['LRE'],
    PrivatKm: istTelefonLre(lreSelect.value) ? 0 : Number(privatkmInput.value),
  };

  const berZeit = berZeitInput.checked;
  const einsatzStart = dayjs(`${Tag}T${daten.Beginn}`);
  const einsatzEndRaw = dayjs(`${Tag}T${daten.Ende}`);
  const einsatzEnd = einsatzEndRaw.isAfter(einsatzStart) ? einsatzEndRaw : einsatzEndRaw.add(1, 'day');

  let coverage: BzCoverage;
  try {
    coverage = classifyBzCoverage(await getBzFuerEinsatz(einsatzStart, einsatzEnd), einsatzStart, einsatzEnd);
    coverage = await ensureCompleteBzSynced(coverage, einsatzStart, einsatzEnd);
  } catch (error) {
    console.error(error);
    return failWith('Die Zeiträume des Folgejahres konnten nicht geladen werden (offline?).', 'error');
  }
  if (!derselbeBenutzer()) return verwerfen();

  if (coverage.kind !== 'complete') {
    if (!berZeit) return failWith(COVERAGE_WARNING[coverage.kind], 'warning', 5000);

    const savedData = Storage.get<IDatenBZ[]>('dataBZ', { default: [] });
    const monat = einsatzStart.month() + 1;

    try {
      let lokalesEnde = einsatzEnd;
      let lokal: BzCoverage = coverage;
      // Über Silvester: Januar-Anteil direkt auf dem Server, lokal nur noch bis zum Jahreswechsel.
      if (reichtInsFolgejahr(einsatzStart, einsatzEnd)) {
        lokalesEnde = einsatzEnd.startOf('year');
        await legeJanuarBzAn(lokalesEnde, einsatzEnd, derselbeBenutzer);
        if (!derselbeBenutzer()) return verwerfen();
        lokal = classifyBzCoverage(
          getBereitschaftsZeitraumDaten(undefined, undefined, { excludeDeleted: true, scope: 'all' }),
          einsatzStart,
          lokalesEnde,
        );
      }

      const schliesse = (offen: BzCoverage, stand: IDatenBZ[]): void => {
        if (offen.kind === 'gap') handleGap(offen, tableBZ, tableBE, monat, stand);
        else if (offen.kind === 'partial') handlePartial(offen, einsatzStart, lokalesEnde, tableBZ, monat, stand);
      };
      if (lokal.kind === 'none') {
        handleNone(einsatzStart, lokalesEnde, tableBZ, monat, savedData);
        // Die Berechnung lässt die Arbeitszeit aus: reicht der Einsatz hinein, braucht er auch dort einen Zeitraum.
        const angelegt = getBereitschaftsZeitraumDaten(undefined, undefined, { excludeDeleted: true, scope: 'all' });
        schliesse(
          classifyBzCoverage(angelegt, einsatzStart, lokalesEnde),
          Storage.get<IDatenBZ[]>('dataBZ', { default: [] }),
        );
      } else schliesse(lokal, savedData);

      await flushResource('BZ');
      coverage = classifyBzCoverage(await getBzFuerEinsatz(einsatzStart, einsatzEnd), einsatzStart, einsatzEnd);
    } catch (error) {
      // Der gemerkte Stand gehört dem vorherigen Benutzer.
      if (!derselbeBenutzer()) return verwerfen();
      Storage.set('dataBZ', savedData);
      reloadBzTable(tableBZ, monat);
      return failWith(
        `Fehler beim Anlegen des Zeitraums: ${error instanceof Error ? error.message : String(error)}`,
        'error',
      );
    }
    if (!derselbeBenutzer()) return verwerfen();
  }

  if (coverage.kind !== 'complete') return failWith(COVERAGE_FINAL_WARNING[coverage.kind], 'warning', 5000);

  const bzIds = coverage.alle.map(bz => bz._id).filter(Boolean) as string[];
  if (bzIds.length) daten.Bereitschaftszeitraum = bzIds;

  if (hasOverlap(einsatzStart, einsatzEnd)) return failWith('Bereitschaftseinsätze dürfen sich nicht überschneiden.');

  if (daten.LRE === LreType.LRE_1 && hasConflictingLre1(einsatzStart, Tag))
    return failWith('Im gewählten Bereitschaftszeitraum existiert bereits ein LRE 1.');

  if ((daten.LRE === LreType.LRE_1 || daten.LRE === LreType.LRE_2) && hasLre12TooClose(einsatzStart))
    return failWith('Weniger als 10 Minuten nach einem LRE 1/2-Einsatz: Bitte "LRE 1/2 ohne x" verwenden.');

  tableBE.instance.rows.add(daten);
  persistBereitschaftsEinsatzTableData(tableBE.instance);
  clearLoading('btnESE');
  return true;
}
