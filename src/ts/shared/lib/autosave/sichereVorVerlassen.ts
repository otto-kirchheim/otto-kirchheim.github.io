import {
  flushAll,
  flushResource,
  getResourceStatus,
  isAutoSaveEnabled,
  onAutoSaveStatus,
} from '@/shared/lib/autosave/autoSave';
import { istVersionVeraltet } from '@/shared/api/FetchRetry';
import { istKonfliktOffen } from '@/shared/lib/autosave/konfliktStatus';
import { hasPendingLocalChanges } from '@/shared/lib/ressource/metaFields';
import normalizeResourceRows from '@/shared/lib/ressource/normalizeResourceRows';
import { resourceDefs } from '@/shared/lib/ressource/resourceConfig';
import Storage, { type TStorageData } from '@/shared/lib/storage/Storage';
import { confirmDialog } from '@/shared/ui/dialog/confirmDialog';
import type { CustomHTMLTableElement } from '@/types';

/** Aktion, die ungespeicherte Änderungen verwerfen würde. */
export type TVerlassenAnlass = 'wechseln' | 'abmelden';

interface OffeneRessource {
  beschreibung: string;
  anzahl: number;
  loeschungen: boolean;
}

/** Ressourcen mit ungespeicherten Änderungen: aus der Tabelle, ohne gemountete Tabelle aus dem Storage. */
function offeneRessourcen(): OffeneRessource[] {
  return resourceDefs().flatMap(({ tableId, storageKey, beschreibung }) => {
    const table = document.querySelector<CustomHTMLTableElement>(`#${tableId}`)?.instance;
    if (table) {
      const aenderungen = table.rows.getChanges(true);
      const anzahl = aenderungen.create.length + aenderungen.update.length + aenderungen.delete.length;
      return anzahl ? [{ beschreibung, anzahl, loeschungen: aenderungen.delete.length > 0 }] : [];
    }
    if (!Storage.check(storageKey as TStorageData)) return [];
    const zeilen = normalizeResourceRows<{ __localState?: string }>(Storage.get(storageKey as TStorageData, true));
    if (!hasPendingLocalChanges(zeilen)) return [];
    return [{ beschreibung, anzahl: 1, loeschungen: zeilen.some(zeile => zeile.__localState === 'deleted') }];
  });
}

/** Läuft gerade ein Speichervorgang? */
function speichertGerade(): boolean {
  return [...resourceDefs().map(def => def.key), 'settings' as const].some(
    key => getResourceStatus(key).status === 'saving',
  );
}

/** Wartet, bis kein Speichervorgang mehr läuft (auch kein direkt angehängter Folgelauf). */
async function warteAufSpeicherEnde(): Promise<void> {
  while (speichertGerade()) {
    await new Promise<void>(resolve => {
      const abmelden = onAutoSaveStatus(() => {
        abmelden();
        resolve();
      });
    });
  }
}

/**
 * Würden bei Jahreswechsel oder Abmelden jetzt Änderungen verloren gehen?
 *
 * @returns `true`, wenn `sichereVorVerlassen` vorher laufen muss.
 */
export function hatUngespeichertes(): boolean {
  return offeneRessourcen().length > 0 || speichertGerade() || getResourceStatus('settings').status === 'pending';
}

let laeuft = false;

/** Sendet und fragt nach, siehe `sichereVorVerlassen`. */
async function sichere(anlass: TVerlassenAnlass): Promise<boolean> {
  const vorgang = anlass === 'wechseln' ? 'Jahreswechsel' : 'Abmelden';
  const titel = anlass === 'wechseln' ? 'Jahr wechseln' : 'Abmelden';
  const namen = (offen: OffeneRessource[]) => offen.map(eintrag => eintrag.beschreibung).join(', ');
  const anzahl = (offen: OffeneRessource[]) => offen.reduce((summe, eintrag) => summe + eintrag.anzahl, 0);

  await warteAufSpeicherEnde();

  // Nicht senden bei offenem Konflikt (überschriebe den Server, bevor der Benutzer gewählt hat) und bei veralteter
  // App-Version (der Server nimmt nichts mehr an).
  if (!istKonfliktOffen() && !istVersionVeraltet()) {
    const einstellungenOffen = getResourceStatus('settings').status === 'pending';
    const offen = offeneRessourcen();

    if (offen.length && (offen.some(eintrag => eintrag.loeschungen) || !isAutoSaveEnabled())) {
      const speichern = await confirmDialog(
        `Noch nicht gespeichert: ${namen(offen)}.\nVor dem ${vorgang} jetzt speichern? Vorgemerkte Löschungen werden dabei ausgeführt.`,
        { title: titel, confirmLabel: 'Speichern und fortfahren', confirmColor: 'warning' },
      );
      if (!speichern) return false;
    }

    if (offen.length) {
      await flushAll();
      await warteAufSpeicherEnde();
      // Zweiter Lauf nur nach Fortschritt: z. B. ein Einsatz, dessen Zeitraum erst jetzt auf dem Server liegt.
      const rest = offeneRessourcen();
      if (rest.length && anzahl(rest) < anzahl(offen)) {
        await flushAll();
        await warteAufSpeicherEnde();
      }
    }
    if (einstellungenOffen) await flushResource('settings');
  }

  // Der Server kann beim Speichern abgemeldet haben (abgelaufene Sitzung): dann ist nichts mehr zu tun.
  if (!Storage.check('Benutzer')) return false;

  // Ohne aktuelle Version lässt sich kein Jahr laden: hierbleiben, nichts verwerfen. Den Hinweis zum Aktualisieren
  // zeigt `setVersionOutdated`.
  if (anlass === 'wechseln' && istVersionVeraltet()) return false;

  const rest = offeneRessourcen();
  if (!rest.length) return true;
  const grund = istVersionVeraltet() ? '\nDie App ist veraltet, Speichern ist nicht mehr möglich.' : '';
  return confirmDialog(`Nicht gespeichert: ${namen(rest)}.${grund}\nDiese Änderungen gehen verloren.`, {
    title: titel,
    confirmLabel: `Trotzdem ${anlass}`,
  });
}

/**
 * Rettet ungespeicherte Änderungen vor Jahreswechsel oder Abmelden. Neue und geänderte Zeilen werden gesendet;
 * vorgemerkte Löschungen (oder alles bei abgeschaltetem AutoSave) erst nach Rückfrage. Bleibt etwas offen, entscheidet
 * der Benutzer, ob es verworfen wird.
 *
 * @param anlass - `wechseln` (Jahr) oder `abmelden`.
 * @returns `true`, wenn fortgefahren werden darf; `false` bei Abbruch oder wenn schon eine Rückfrage läuft.
 */
export async function sichereVorVerlassen(anlass: TVerlassenAnlass): Promise<boolean> {
  if (laeuft) return false;
  laeuft = true;
  try {
    return await sichere(anlass);
  } finally {
    laeuft = false;
  }
}
