import submitBereitschaftsEinsatz from './submitBereitschaftsEinsatz';
import { classifyBzCoverage, isBzUnsynced, ensureCompleteBzSynced, getBzFuerEinsatz } from './bzCoverage';
import type { BzCoverage } from './bzCoverage';
import { hasOverlap, hasConflictingLre1, hasLre12TooClose } from './bereitschaftsEinsatzPruefungen';
import applyBereitschaftsVorgabe from './applyBereitschaftsVorgabe';
import calculateBereitschaftsZeiten from './calculateBereitschaftsZeiten';
import { B_WECHSEL_STUNDE, B_WECHSEL_MINUTE, B_WECHSEL_ZEIT } from './constants';
import submitBereitschaftsZeiten from './submitBereitschaftsZeiten';
import getBereitschaftsEinsatzDaten from './getBereitschaftsEinsatzDaten';
import getBereitschaftsZeitraumDaten from './getBereitschaftsZeitraumDaten';
import updateBereitschaftsDatum from './updateBereitschaftsDatum';
import toggleBereitschaftsEigeneWerte from './toggleBereitschaftsEigeneWerte';
import hideBereitschaftsNachtfelder from './hideBereitschaftsNachtfelder';
import isSameBereitschaftsEinsatz from './isSameBereitschaftsEinsatz';
import { mergePerWeekdaySchicht } from '@/shared/lib/schicht/resolveSchichtDay';
import { resolveBzVon, resolveBzBis } from './resolveBereitschaftsGrenze';
import mergeSchichtenOverrides from './mergeSchichtenOverrides';
import { setBereitschaftRuntimeOverrides, getBereitschaftRuntimeOverrides } from './bereitschaftRuntimeOverrides';
import type { CustomTable } from '@/shared/ui/custom-table/CustomTable';
import type { IDatenBE, IDatenBZ } from '@/types';
import persistTableData from '@/shared/lib/ressource/persistTableData';

/**
 * Schreibt die aktuellen BZ-Tabellenzeilen per `persistTableData` in den Storage.
 *
 * @param ft - Bereitschaftszeitraum-Tabelle (BZ).
 */
const persistBereitschaftsZeitraumTableData = (ft: CustomTable<IDatenBZ>) => persistTableData('BZ', ft);
/**
 * Schreibt die aktuellen BE-Tabellenzeilen per `persistTableData` in den Storage.
 *
 * @param ft - Bereitschaftseinsatz-Tabelle (BE).
 */
const persistBereitschaftsEinsatzTableData = (ft: CustomTable<IDatenBE>) => persistTableData('BE', ft);

export type { BzCoverage };
export {
  submitBereitschaftsEinsatz,
  classifyBzCoverage,
  getBzFuerEinsatz,
  isBzUnsynced,
  ensureCompleteBzSynced,
  hasOverlap,
  hasConflictingLre1,
  hasLre12TooClose,
  applyBereitschaftsVorgabe,
  calculateBereitschaftsZeiten,
  B_WECHSEL_STUNDE,
  B_WECHSEL_MINUTE,
  submitBereitschaftsZeiten,
  getBereitschaftsEinsatzDaten,
  getBereitschaftsZeitraumDaten,
  updateBereitschaftsDatum,
  toggleBereitschaftsEigeneWerte,
  hideBereitschaftsNachtfelder,
  isSameBereitschaftsEinsatz,
  persistBereitschaftsEinsatzTableData,
  persistBereitschaftsZeitraumTableData,
  mergePerWeekdaySchicht,
  resolveBzVon,
  resolveBzBis,
  B_WECHSEL_ZEIT,
  mergeSchichtenOverrides,
  setBereitschaftRuntimeOverrides,
  getBereitschaftRuntimeOverrides,
};
