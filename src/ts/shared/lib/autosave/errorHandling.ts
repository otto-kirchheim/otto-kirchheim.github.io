import { erzeugeDbDialog } from '@/shared/ui/dialog/dbDialog';
import type { CustomTable, CustomTableTypes, Row } from '../../ui/custom-table/CustomTable';
import type { BulkErrorEntry } from '@/shared/api/apiService';
import type { TResourceKey } from '@/types';
import type { RowErrorMatch } from './savePipeline';

/**
 * Markiert die vom Server abgelehnten Zeilen als `error` (Ursprungszustand und Servermeldung bleiben
 * an der Zeile) und zeichnet die Tabelle neu.
 *
 * @param table - Tabelle, in der die Zeilen liegen.
 * @param rowErrorMatches - Zuordnung Fehler zu Zeile aus `collectRowErrorMatches`.
 * @param errors - Fehlereintraege der Bulk-Antwort.
 * @returns Die unveraenderten `errors` (leer, wenn keine Fehler vorlagen).
 */
export function markErrorRows(
  table: CustomTable<CustomTableTypes>,
  rowErrorMatches: RowErrorMatch[],
  errors: BulkErrorEntry[],
): BulkErrorEntry[] {
  if (errors.length === 0) return [];

  let marked = false;
  for (const { row, error, sourceState } of rowErrorMatches) {
    row._state = 'error';
    row._errorState = sourceState;
    row._errorMessage = error.message;
    marked = true;
  }

  if (marked && typeof table.drawRows === 'function') {
    table.drawRows();
  }

  return errors;
}

/**
 * Loesungsvorschlag je Fehlerklasse, der an die Servermeldung angehaengt wird. Ohne `code` (aelteres
 * Backend) oder bei `UNKNOWN`/`BUSINESS_RULE` bleibt die Meldung unveraendert.
 */
const FEHLER_HINWEISE: Partial<Record<NonNullable<BulkErrorEntry['code']>, (e: BulkErrorEntry) => string>> = {
  NOT_FOUND: e =>
    e.operation === 'update'
      ? 'Der Eintrag existiert auf dem Server nicht mehr (z. B. auf einem anderen Gerät gelöscht). Löschen und neu anlegen.'
      : 'Der Eintrag gehört nicht zu diesem Konto oder existiert nicht mehr.',
  OVERLAP: () => 'Zeiten ändern oder den überschneidenden Eintrag prüfen.',
  DUPLICATE: () => 'Den vorhandenen Eintrag bearbeiten statt einen zweiten anzulegen.',
  VALIDATION: () => 'Eingaben prüfen und korrigieren.',
};

/**
 * Haengt der Servermeldung einen Loesungsvorschlag an, wenn der Fehler eine bekannte Klasse hat.
 *
 * @param error - Fehlereintrag der Bulk-Antwort.
 * @returns Fehler mit (ggf.) erweiterter `message`; sonst unveraendert.
 */
export function mitLoesungshinweis(error: BulkErrorEntry): BulkErrorEntry {
  const hinweis = error.code ? FEHLER_HINWEISE[error.code]?.(error) : undefined;
  return hinweis ? { ...error, message: `${error.message} ${hinweis}` } : error;
}

export const OVERLAP_BLOCK_MESSAGE =
  'Überschneidet sich mit einer noch nicht gespeicherten Löschung. Bitte manuell auf „Speichern" klicken, damit die Löschung mit übernommen wird.';

/**
 * Markiert Zeilen, die AutoSave wegen Überschneidung mit einer ungesyncten Löschung zurückhält
 * (siehe `overlapGuard.ts`), mit der Fehler-Darstellung echter Server-Fehler (rote Zeile, Tooltip,
 * Modal-Banner). So sieht der Nutzer den Grund, ohne dass die Zeile gesendet wird.
 *
 * @param table - Tabelle, in der die Zeilen liegen.
 * @param rows - Blockierte Zeilen aus `findOverlapBlockedRows`; bei leerer Liste passiert nichts.
 */
export function markOverlapBlockedRows(table: CustomTable<CustomTableTypes>, rows: Row<CustomTableTypes>[]): void {
  if (rows.length === 0) return;

  for (const row of rows) {
    const dirtyState = row._state === 'error' ? (row._errorState ?? 'new') : (row._state as 'new' | 'modified');
    row._state = 'error';
    row._errorState = dirtyState;
    row._errorMessage = OVERLAP_BLOCK_MESSAGE;
  }

  if (typeof table.drawRows === 'function') table.drawRows();
}

/**
 * Baut die Kurzbezeichnung einer Zeile fuer die Fehlerliste: die sichtbaren Spaltenwerte
 * (ohne Bearbeiten-Spalte, HTML entfernt, ohne Duplikate), hoechstens vier, mit ` · ` verbunden.
 *
 * @param row - Tabellenzeile.
 * @returns Bezeichnung oder leerer String, wenn die Zeile keine Spalten kennt.
 */
export function buildRowLabel(row: Row<CustomTableTypes>): string {
  if (!row.columns?.array) return '';
  const parts = row.columns.array
    .filter(col => col.visible && col.name !== 'editing')
    .map(col => {
      const html = col.parser(row.cells[col.name] as CustomTableTypes[string]).toString();
      return (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').trim();
    })
    .filter(s => s.length > 0);
  return [...new Set(parts)].slice(0, 4).join(' · ');
}

/**
 * Erzeugt das HTML eines Eintrags der Fehlerliste (Operation, Zeilenbezeichnung, Meldung).
 * Alle Texte werden mit `escapeHtml` maskiert.
 *
 * @param err - Fehlereintrag der Bulk-Antwort.
 * @param globalIdx - Laufende Nummer, falls weder Label noch Id vorliegen (`#n`).
 * @returns `<li>`-Markup.
 */
function buildErrorItemHtml(err: BulkErrorEntry, globalIdx: number): string {
  /**
   * Uebersetzt die Bulk-Operation in die Anzeigebezeichnung.
   *
   * @param op - Operation des Fehlers.
   * @returns Deutsche Bezeichnung.
   */
  const opLabel = (op: BulkErrorEntry['operation']) =>
    op === 'create' ? 'Erstellen' : op === 'update' ? 'Ändern' : 'Löschen';
  const rowDesc = err.label ?? (err.operation !== 'create' && err.id ? err.id : `#${globalIdx + 1}`);
  return `<li class="trennliste-eintrag">
    <div class="db-stack" data-gap="2x-small">
      <div class="db-stack" data-direction="row" data-gap="x-small" data-alignment="center" data-wrap="true">
        <span class="db-tag" data-semantic="critical" data-emphasis="strong">${escapeHtml(opLabel(err.operation))}</span>
        <span class="db-infotext" data-show-icon-leading="false">${escapeHtml(rowDesc)}</span>
      </div>
      <span class="db-infotext" data-semantic="critical" data-icon="exclamation_mark_circle">${escapeHtml(err.message)}</span>
    </div>
  </li>`;
}

/**
 * Zeigt die Fehler eines Speichervorgangs in einem Dialog. Ist bereits ein Fehlerdialog offen,
 * werden die Eintraege dort angehaengt und der Zaehler aktualisiert.
 *
 * @param _resource - Betroffene Ressource (derzeit ungenutzt).
 * @param errors - Anzuzeigende Fehlereintraege.
 */
export function showErrorDialog(_resource: Exclude<TResourceKey, 'settings'>, errors: BulkErrorEntry[]): void {
  // Offenen Fehlerdialog erweitern statt einen zweiten zu stapeln (`[open]` setzt der native `<dialog>`).
  const existingModal = document.querySelector<HTMLElement>('dialog[open] [data-error-dialog]');
  if (existingModal) {
    const list = existingModal.querySelector('ul');
    const countEl = existingModal.querySelector<HTMLElement>('[data-error-count]');
    if (list) {
      const offset = list.querySelectorAll('li').length;
      errors.forEach((err, i) => {
        list.insertAdjacentHTML('beforeend', buildErrorItemHtml(err, offset + i));
      });
      if (countEl) {
        const total = list.querySelectorAll('li').length;
        countEl.textContent = `${total} Fehler gefunden:`;
      }
    }
    return;
  }

  const itemsHtml = errors.map((err, i) => buildErrorItemHtml(err, i)).join('');

  const { inhalt, fuss, schliessen } = erzeugeDbDialog(
    () => {
      /* nichts aufzuraeumen -- `erzeugeDbDialog` entfernt den Dialog selbst */
    },
    { titel: 'Fehler beim Speichern', kopfKlassen: ['db-color-critical'], containerSize: 'medium' },
  );

  inhalt.dataset['errorDialog'] = 'true';
  inhalt.innerHTML = `
    <div class="db-stack" data-gap="small">
      <strong data-error-count>${errors.length} Fehler gefunden:</strong>
      <ul class="trennliste">${itemsHtml}</ul>
      <div class="db-notification" data-semantic="informational" data-variant="standalone">
        <span data-area="content">Die fehlerhaften Zeilen sind in der Tabelle rot markiert und können erneut gespeichert werden.</span>
      </div>
    </div>
  `;
  fuss.innerHTML = `<button type="button" class="db-button" data-variant="filled" data-dialog-dismiss="modal">Schließen</button>`;

  // Der Fokus muss raus, bevor der Dialog verschwindet -- sonst bleibt er am entfernten Knoten.
  fuss.addEventListener('click', event => {
    if (!(event.target as HTMLElement | null)?.closest('[data-dialog-dismiss="modal"]')) return;
    (document.activeElement as HTMLElement | null)?.blur();
    schliessen();
  });
}

/**
 * Markiert alle Zeilen eines fehlgeschlagenen HTTP-Requests als Fehler. Greift, wenn der gesamte
 * Request mit einer Exception abbricht, statt Einzelfehler in `result.errors` zu liefern.
 *
 * @param table - Tabelle, in der die Zeilen liegen.
 * @param changeRows - Snapshot aus `getChangeRows()`, VOR dem Request genommen. Nur diese Zeilen
 *   waren Teil der Anfrage; waehrend des Requests neu angelegte/geaenderte Zeilen bleiben fuer den
 *   naechsten Save-Lauf vorgemerkt (AutoSave-Commit-Race).
 * @param message - Fehlermeldung, die an jeder betroffenen Zeile haengt.
 */
export function markFetchErrorRows(
  table: CustomTable<CustomTableTypes>,
  changeRows: { create: Row<CustomTableTypes>[]; update: Row<CustomTableTypes>[]; delete: Row<CustomTableTypes>[] },
  message: string,
): void {
  let marked = false;

  for (const row of changeRows.create) {
    row._state = 'error';
    row._errorState = 'new';
    row._errorMessage = message;
    marked = true;
  }
  for (const row of changeRows.update) {
    row._state = 'error';
    row._errorState = 'modified';
    row._errorMessage = message;
    marked = true;
  }
  for (const row of changeRows.delete) {
    row._state = 'error';
    row._errorState = 'deleted';
    row._errorMessage = message;
    marked = true;
  }

  if (marked && typeof table.drawRows === 'function') table.drawRows();
}

/**
 * Maskiert die HTML-Sonderzeichen `& < > " '` fuer die Einbettung in `innerHTML`.
 *
 * @param text - Rohtext.
 * @returns Maskierter Text.
 */
export function escapeHtml(text: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  };
  return text.replace(/[&<>"']/g, m => map[m]);
}
