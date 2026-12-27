import type { CustomHTMLTableElement, IDatenEWT, TResourceKey } from '@/types';
import { default as Storage, type TStorageData } from '@/shared/lib/storage/Storage';
import { publishEvent } from '@/shared/lib/events/appEvents';
import dayjs from '@/shared/lib/date/configDayjs';
import { createSnackBar } from '@/shared/ui/snackbar/CustomSnackbar';

/** Meta-Felder einer Storage-Zeile (siehe `mergeVisibleResourceRows`). */
type StorageZeile = { __localState?: string; __errorMessage?: string; _id?: string };

/**
 * Übernimmt geänderte EWT-Felder (z.B. Beginn/Ende oder eine daraus abgeleitete Dauer) in eine
 * abhängige Ressource (Neben/EA), die per `EWT`-Referenz verknüpft ist — sowohl im Storage als
 * auch in der ggf. gerade geöffneten Live-`CustomTable`. Nur `deriveFields` (welche Felder aus
 * dem EWT-Datensatz abgeleitet werden) ist pro Ressource unterschiedlich. Ohne Änderung im Storage
 * bleibt auch die Tabelle unberührt, außer beim Verknüpfen (siehe unten).
 *
 * Wurde der Tag einer EWT geändert (`config.verschoben`), wandert der verknüpfte Eintrag mit und eine Snackbar weist
 * darauf hin. Hat die Ressource am Zieltag schon einen Eintrag, bleibt der Tag (der Server erlaubt nur einen je Tag),
 * mit Warnung. Geänderte Storage-Zeilen werden als `modified` markiert: ohne geöffnete Tabelle (Tab aus) sendet sie
 * sonst niemand.
 *
 * Hat eine EWT gerade erst ihre `_id` bekommen (`config.neu`), wird eine noch nicht gesendete Zeile desselben Tags ohne
 * Verknüpfung damit verbunden: Der Dialog konnte die EWT noch nicht anbieten, und der Server verlangt sie. Nur bei
 * genau einer EWT an dem Tag, die noch kein anderer Eintrag nutzt, und genau einer solchen Zeile. Online steht eine neue
 * Zeile nur in der Tabelle, deshalb zählen Storage und Tabelle.
 *
 * @typeParam T - Zeilentyp der abhängigen Ressource.
 * @param updatedEwtRows - Geänderte EWT-Zeilen; Zeilen ohne `_id` werden ignoriert.
 * @param config - `storageKey`/`tableId`/`resource` der abhängigen Ressource, `deriveFields`, das aus einer EWT-Zeile
 *   die zu übernehmenden Felder liefert, `titel` der Hinweise, `verschoben` (Ids der EWT mit neuem Tag) und `neu`
 *   (Ids gerade erst gespeicherter EWT).
 */
export function syncFieldsFromEwtRows<T extends { EWT?: string; Tag: string }>(
  updatedEwtRows: IDatenEWT[],
  config: {
    storageKey: TStorageData;
    tableId: string;
    resource: TResourceKey;
    deriveFields: (ewt: IDatenEWT) => Partial<T>;
    titel: string;
    verschoben?: readonly string[];
    neu?: readonly string[];
  },
): void {
  if (updatedEwtRows.length === 0) return;

  const ewtById = new Map<string, IDatenEWT>(updatedEwtRows.filter(e => e._id).map(e => [e._id as string, e]));

  /**
   * Prüft, ob `patch` mindestens einen Wert enthält, der vom aktuellen Zielwert abweicht.
   *
   * @param target - Aktuelle Zeile.
   * @param patch - Abgeleitete Felder.
   * @returns `true`, wenn ein Feld abweicht.
   */
  function hasChanges(target: T, patch: Partial<T>): boolean {
    return Object.entries(patch).some(([key, value]) => (target as Record<string, unknown>)[key] !== value);
  }

  const currentData = Storage.get<(T & StorageZeile)[]>(config.storageKey, { default: [] });
  const aktiv = currentData.filter(item => item.__localState !== 'deleted');
  const table = document.querySelector<CustomHTMLTableElement<T>>(`#${config.tableId}`)?.instance ?? null;
  const tabellenZeilen = (table?.rows.array ?? [])
    .filter(row => row._state !== 'deleted')
    .map(row => ({ ...(row.cells as T), _id: row._id }) as T & StorageZeile);
  const neueTage = new Map<string, string>();
  const hinweise: string[] = [];
  const warnungen: string[] = [];

  /**
   * @param tag - Datum als `DD.MM.YYYY`.
   * @returns Datum als `DD.MM.`.
   */
  const kurz = (tag: string): string => dayjs(tag, 'DD.MM.YYYY').format('DD.MM.');

  for (const item of aktiv) {
    if (!item.EWT || !config.verschoben?.includes(item.EWT)) continue;
    const ewt = ewtById.get(item.EWT);
    if (!ewt) continue;
    const ziel = dayjs(ewt.Tag).format('DD.MM.YYYY');
    if (ziel === item.Tag) continue;
    if (aktiv.some(other => other !== item && other.Tag === ziel)) {
      warnungen.push(
        `Am ${kurz(ziel)} gibt es schon einen Eintrag. Der mit der EWT verknüpfte bleibt am ${kurz(item.Tag)}, bitte von Hand anpassen.`,
      );
      continue;
    }
    neueTage.set(item.EWT, ziel);
    hinweise.push(`Verknüpften Eintrag vom ${kurz(item.Tag)} auf den ${kurz(ziel)} verschoben.`);
  }

  /**
   * @param wert - Zellwert.
   * @returns `true` für fehlende und leere Werte.
   */
  const istLeer = (wert: unknown): boolean =>
    wert === undefined || wert === null || wert === '' || (Array.isArray(wert) && wert.length === 0);

  /**
   * Der Ladeweg ergänzt Felder (Neben: Zulagen), deshalb kein Vergleich auf Gleichheit.
   *
   * @param gespeichert - Zeile aus dem Storage.
   * @param sichtbar - Zeile aus der Tabelle.
   * @returns `true`, wenn sie sich in keinem fachlichen Feld widersprechen, das beide gefüllt haben.
   */
  const dieselbeZeile = (gespeichert: T & StorageZeile, sichtbar: T & StorageZeile): boolean =>
    Object.entries(gespeichert).every(([key, wert]) => {
      const anderer = (sichtbar as Record<string, unknown>)[key];
      if (key.startsWith('__') || key === '_id' || istLeer(wert) || istLeer(anderer)) return true;
      return JSON.stringify(wert) === JSON.stringify(anderer);
    });

  // Neu gespeicherte EWT je Tag, mit denen eine ungesendete Zeile verknuepft werden kann.
  const freieNeue = new Map<string, IDatenEWT>();
  if (config.neu?.length) {
    const jeTag = new Map<string, IDatenEWT[]>();
    for (const ewt of updatedEwtRows as (IDatenEWT & StorageZeile)[]) {
      if (ewt.__localState === 'deleted') continue;
      const tag = dayjs(ewt.Tag).format('DD.MM.YYYY');
      jeTag.set(tag, [...(jeTag.get(tag) ?? []), ewt]);
    }
    for (const [tag, [ewt, ...weitere]] of jeTag) {
      if (weitere.length > 0 || !ewt._id || !config.neu.includes(ewt._id)) continue;
      if ([...aktiv, ...tabellenZeilen].some(item => item.EWT === ewt._id)) continue;
      const offene = (zeilen: (T & StorageZeile)[]) =>
        zeilen.filter(item => !item.EWT && !item._id && item.Tag === tag);
      const [imStorage, ...weitereImStorage] = offene(aktiv);
      const [inTabelle, ...weitereInTabelle] = offene(tabellenZeilen);
      // Dieselbe Zeile steht meist in beiden; zwei verschiedene zählen als zwei.
      if (weitereImStorage.length > 0 || weitereInTabelle.length > 0) continue;
      if (imStorage && inTabelle && !dieselbeZeile(imStorage, inTabelle)) continue;
      freieNeue.set(tag, ewt);
    }
  }

  /**
   * @param item - Zeile.
   * @returns Noch nicht gesendete Zeile ohne Verknüpfung: die neue EWT ihres Tags.
   */
  const neueEwtFuer = (item: T & StorageZeile): IDatenEWT | undefined =>
    item.EWT || item._id ? undefined : freieNeue.get(item.Tag);

  /**
   * @param item - Zeile.
   * @returns Zu übernehmende Felder; `null`, wenn die Zeile keine betroffene EWT hat oder nichts abweicht.
   */
  const patchFor = (item: T): Partial<T> | null => {
    const neueEwt = neueEwtFuer(item);
    if (neueEwt) return { EWT: neueEwt._id, ...config.deriveFields(neueEwt) } as Partial<T>;
    const ewt = item.EWT ? ewtById.get(item.EWT) : undefined;
    if (!ewt) return null;
    const tag = neueTage.get(item.EWT as string);
    const patch: Partial<T> = { ...config.deriveFields(ewt), ...(tag ? { Tag: tag } : {}) };
    return hasChanges(item, patch) ? patch : null;
  };

  // Je Tag nur ein Hinweis, auch wenn die Zeile im Storage und in der Tabelle steht.
  const verknuepft = new Map<string, string>();
  const merkeVerknuepfung = (item: T, patch: Partial<T>): void => {
    const uebernommen = hasChanges(item, { ...patch, EWT: item.EWT });
    verknuepft.set(
      item.Tag,
      `Eintrag vom ${kurz(item.Tag)} mit der EWT verknüpft${uebernommen ? ', Werte aus der EWT übernommen' : ''}.`,
    );
  };

  let storageChanged = false;
  const nextData = currentData.map(item => {
    if (item.__localState === 'deleted') return item;
    const patch = patchFor(item);
    if (!patch) return item;
    storageChanged = true;
    if (neueEwtFuer(item)) merkeVerknuepfung(item, patch);
    const offen =
      item._id && !item.__errorMessage && (item.__localState ?? 'unchanged') === 'unchanged'
        ? { __localState: 'modified' }
        : {};
    return { ...item, ...patch, ...offen };
  });

  if (warnungen.length > 0) {
    createSnackBar({
      message: `${config.titel}<br/>${warnungen.join('<br/>')}`,
      status: 'warning',
      timeout: 10000,
      fixed: true,
    });
  }
  if (storageChanged) Storage.set(config.storageKey, nextData);

  // Ohne Änderung im Storage wird nur verknüpft: ein abweichender Stand in der Tabelle bleibt sonst stehen.
  const tableChanged =
    table?.rows.patchCellsAsModified(row => {
      const zeile = { ...(row.cells as T), _id: row._id } as T & StorageZeile;
      const verknuepfen = Boolean(neueEwtFuer(zeile));
      if (!verknuepfen && !storageChanged) return null;
      const patch = patchFor(zeile);
      if (!patch) return null;
      if (verknuepfen) merkeVerknuepfung(zeile, patch);
      return { ...row.cells, ...patch };
    }) ?? false;

  const meldungen = [...hinweise, ...verknuepft.values()];
  if (meldungen.length > 0) {
    createSnackBar({
      message: `${config.titel}<br/>${meldungen.join('<br/>')}`,
      status: 'info',
      timeout: 6000,
      fixed: true,
    });
  }
  if (!tableChanged) return;
  if (typeof table?.drawRows === 'function') table.drawRows();
  publishEvent('data:changed', { resource: config.resource, action: 'update' });
}
