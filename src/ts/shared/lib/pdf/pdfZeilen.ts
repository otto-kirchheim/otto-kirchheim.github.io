import type { FeaturePdfContext, FeatureResourceKey } from '@/shared/lib/feature';
import { tableIdOf } from '@/shared/lib/ressource/resourceConfig';
import tableToArray from '@/shared/lib/ressource/tableToArray';
import type { CustomTableTypes } from '@/shared/ui/custom-table/CustomTable';

/**
 * Zeilen einer Ressource für den PDF-Datenaufbau eines Features: die übergebenen (`context.tabellen`, z. B. die Daten
 * eines anderen Benutzers in der Editor-Vorschau), sonst die Zeilen der Tabelle im Tab (eigener Download).
 *
 * @typeParam T - Zeilentyp der Tabelle.
 * @param context - Kontext des Datenaufbaus (`FeaturePdfContext`).
 * @param key - Ressourcen-Schlüssel (`BZ`, `BE`, `EWT`, `N`, `EA`).
 * @returns Zeilen aller Monate; der Aufrufer filtert auf den Exportmonat.
 * @throws {Error} Ohne übergebene Zeilen und ohne Tabelle im DOM (`tableToArray`).
 */
export function pdfZeilen<T extends CustomTableTypes>(context: FeaturePdfContext, key: FeatureResourceKey): T[] {
  return (context.tabellen?.[key] as T[] | undefined) ?? tableToArray<T>(tableIdOf(key));
}
