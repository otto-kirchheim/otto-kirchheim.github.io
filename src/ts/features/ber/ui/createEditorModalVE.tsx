import {
  createRef,
  type FC,
  type SubmitEvent,
  Fragment,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useState,
} from 'react';

import { CustomTable, Row } from '@/shared/ui/custom-table/CustomTable';
import MyCheckbox from '@/shared/ui/form/MyCheckbox';
import MyFormModal from '@/shared/ui/modal/MyFormModal';
import MyInput from '@/shared/ui/form/MyInput';
import MyModalBody from '@/shared/ui/modal/MyModalBody';
import showModal, { schliesseModal } from '@/shared/ui/modal/showModal';
import type { BereitschaftSchichtTyp, IVorgabenU, IVorgabenUaZ, IVorgabenUvorgabenB } from '@/types';
import { default as Storage } from '@/shared/lib/storage/Storage';
import saveTableDataVorgabenU from '../model/saveTableDataVorgabenU';
import { DBButton, DBCheckbox, DBDivider, DBInfotext, DBStack } from '@db-ux/react-core-components';
import { Gruppe } from '@/shared/ui/gruppe/Gruppe';
import { SchichtOverrideEditor } from './SchichtOverrideEditor';
import { markiereEinstellungenOffen } from '@/shared/lib/storage/offeneEinstellungen';

const SCHICHT_LABELS: Record<BereitschaftSchichtTyp, string> = {
  frueh: 'Früh',
  spaet: 'Spät',
  nacht: 'Nacht',
  sonder: 'Sonder',
};

type vorgabenBElement = { tag: number; zeit?: string; Nwoche?: boolean };

const WEEKDAY_SLOTS: Array<{ tag: number; short: string }> = [
  { tag: 1, short: 'Mo' },
  { tag: 2, short: 'Di' },
  { tag: 3, short: 'Mi' },
  { tag: 4, short: 'Do' },
  { tag: 5, short: 'Fr' },
  { tag: 6, short: 'Sa' },
  { tag: 7, short: 'So' },
];

const SLOT_LOOKUP_BY_TAG: Record<number, number> = {
  1: 0,
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  7: 6,
  0: 6, // Altdaten: Sonntag wurde früher als 0 gespeichert
};

/**
 * Wandelt Wochentag und Folgewochen-Flag in einen Slot-Index des Wochenrasters um.
 *
 * @param tag - Wochentag 1 (Mo) bis 7 (So); ungültige Werte ergeben Slot 0.
 * @param Nwoche - `true`, wenn der Tag in der Folgewoche liegt (wirkt nur bei `allowSecondWeek`).
 * @param allowSecondWeek - `false` beschränkt die Auswahl auf die erste Woche (Slots 0-6).
 * @returns Slot-Index 0-13 (0-6 = Woche 1, 7-13 = Woche 2).
 */
const getSlotFromTag = (tag: number, Nwoche = false, allowSecondWeek = true): number => {
  const baseIndex = SLOT_LOOKUP_BY_TAG[tag] ?? -1;
  if (baseIndex < 0) return 0;
  if (!allowSecondWeek) return baseIndex;
  return baseIndex + (Nwoche ? 7 : 0);
};

/**
 * Umkehrung von `getSlotFromTag`: Slot-Index zurück in Wochentag und Folgewochen-Flag.
 *
 * @param slot - Slot-Index; wird auf 0-13 begrenzt.
 * @returns Wochentag 1-7 und `Nwoche` (`true` ab Slot 7).
 */
const getTagFromSlot = (slot: number): { tag: number; Nwoche: boolean } => {
  const normalizedSlot = Math.max(0, Math.min(13, slot));
  return {
    tag: WEEKDAY_SLOTS[normalizedSlot % 7].tag,
    Nwoche: normalizedSlot >= 7,
  };
};

/**
 * Erzeugt die Anzeigebeschriftung eines Slots (Wochentag-Kürzel plus Woche).
 *
 * @param slot - Slot-Index; wird auf 0-13 begrenzt.
 * @returns Beschriftung wie "Mo W1" oder "So W2".
 */
const getSlotLabel = (slot: number): string => {
  const normalizedSlot = Math.max(0, Math.min(13, slot));
  const weekLabel = normalizedSlot >= 7 ? 'W2' : 'W1';
  return `${WEEKDAY_SLOTS[normalizedSlot % 7].short} ${weekLabel}`;
};

type WeekdayRangeSelectorProps = {
  startId: string;
  endId: string;
  label: string;
  startHasNwoche: boolean;
  initialStart: vorgabenBElement;
  initialEnd: vorgabenBElement;
};

/**
 * Wochentag-Bereichswähler über 14 Slots (zwei Wochen), bedienbar per Tap (Start, dann Ende) oder Maus-Drag.
 * Das Ergebnis steht in versteckten Inputs (`#<startId>Tag`, `#<endId>Tag`, `#<endId>Nwoche` sowie `#<startId>Nwoche` nur bei `startHasNwoche`), die der Submit-Handler von `EditorModalVE` ausliest.
 *
 * @param props - `startId`/`endId` (Präfix der versteckten Inputs), `label`, `startHasNwoche` (Start in Woche 2 wählbar) und die Anfangswerte `initialStart`/`initialEnd`.
 */
const WeekdayRangeSelector: FC<WeekdayRangeSelectorProps> = ({
  startId,
  endId,
  label,
  startHasNwoche,
  initialStart,
  initialEnd,
}: WeekdayRangeSelectorProps) => {
  // „Sonntag, Folgewoche“ als Start meint den Sonntag der ersten Woche (siehe `resolveNachtDaten`).
  const initialStartSlot =
    startHasNwoche && initialStart.Nwoche && (initialStart.tag === 0 || initialStart.tag === 7)
      ? getSlotFromTag(initialStart.tag, false, true)
      : getSlotFromTag(initialStart.tag, initialStart.Nwoche, startHasNwoche);
  const initialEndSlot = Math.max(getSlotFromTag(initialEnd.tag, initialEnd.Nwoche, true), initialStartSlot);

  const [startSlot, setStartSlot] = useState<number>(initialStartSlot);
  const [endSlot, setEndSlot] = useState<number | null>(initialEndSlot);
  const [startNwocheState, setStartNwocheState] = useState<boolean>(Boolean(initialStart.Nwoche));
  const [awaitingEndSelection, setAwaitingEndSelection] = useState<boolean>(false);
  const [dragAnchor, setDragAnchor] = useState<number | null>(null);

  /**
   * Zweistufige Tap-Auswahl: der erste Tap setzt den Start und lässt das Ende offen, der zweite setzt das Ende (nie vor dem Start).
   *
   * @param slot - Getippter Slot-Index.
   */
  const updateByTap = (slot: number): void => {
    if (!awaitingEndSelection) {
      const nextStartSlot = startHasNwoche ? slot : slot % 7;
      setStartSlot(nextStartSlot);
      setEndSlot(null);
      if (startHasNwoche) setStartNwocheState(nextStartSlot >= 7);
      setAwaitingEndSelection(true);
      return;
    }

    const nextEndSlot = Math.max(slot, startSlot);
    setEndSlot(nextEndSlot);
    setAwaitingEndSelection(false);
  };

  /**
   * Maus: beginnt einen Drag mit diesem Slot als Anker. Touch und Stift verhalten sich wie ein Tap (`updateByTap`).
   *
   * @param event - Pointer-Ereignis des Slot-Buttons.
   * @param slot - Slot-Index des Buttons.
   */
  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>, slot: number): void => {
    if (event.pointerType === 'mouse') {
      const normalizedAnchor = startHasNwoche ? slot : slot % 7;
      setStartSlot(normalizedAnchor);
      setEndSlot(null);
      if (startHasNwoche) setStartNwocheState(normalizedAnchor >= 7);
      setDragAnchor(normalizedAnchor);
      setAwaitingEndSelection(true);
      // Impliziten Pointer-Capture aufheben, damit onPointerEnter auf anderen Buttons feuert
      (event.currentTarget as Element).releasePointerCapture(event.pointerId);
      return;
    }

    updateByTap(slot);
  };

  /**
   * Aktualisiert während eines Drags den Bereich zwischen Anker und aktuellem Slot; ohne aktiven Drag wirkungslos.
   *
   * @param slot - Slot-Index, über den der Zeiger gerade fährt.
   */
  const handlePointerEnter = (slot: number): void => {
    if (dragAnchor === null) return;
    const nextStart = Math.min(dragAnchor, slot);
    const nextEnd = Math.max(dragAnchor, slot);
    setStartSlot(nextStart);
    setEndSlot(nextEnd);
    if (startHasNwoche) setStartNwocheState(nextStart >= 7);
  };

  /**
   * Beendet einen laufenden Drag (Zeiger losgelassen oder Bereich verlassen).
   */
  const clearDrag = (): void => {
    if (dragAnchor !== null) {
      setDragAnchor(null);
      if (endSlot !== null) setAwaitingEndSelection(false);
    }
  };

  const startValue = getTagFromSlot(startSlot);
  const resolvedEndSlot = endSlot ?? startSlot;
  const endValue = getTagFromSlot(resolvedEndSlot);
  const inRangeText =
    endSlot === null ? `${getSlotLabel(startSlot)} -> ...` : `${getSlotLabel(startSlot)} -> ${getSlotLabel(endSlot)}`;

  return (
    <div>
      <DBStack direction="row" wrap alignment="center" gap="x-small" className="wochentag-kopf">
        <strong>{label}</strong>
        <DBInfotext showIcon={false}>Auswahl: {inRangeText}</DBInfotext>
      </DBStack>
      <div className="wochentag-raster" onPointerUp={clearDrag} onPointerLeave={clearDrag}>
        {Array.from({ length: 14 }, (_, slot) => {
          const isStart = slot === startSlot;
          const isEnd = endSlot !== null && slot === endSlot;
          const isInRange = endSlot === null ? slot === startSlot : slot >= startSlot && slot <= endSlot;

          // Start/Ende/Bereich unterscheiden sich ueber Variante und Semantikfarbe des
          // DB-Buttons; ausserhalb des Bereichs bleibt der Schalter neutral umrandet.
          const variante = isStart || isEnd ? 'filled' : isInRange ? 'brand' : 'outlined';
          const farbe = isStart ? 'successful' : isEnd ? 'informational' : undefined;

          return (
            <DBButton
              key={`${startId}-${slot}`}
              type="button"
              variant={variante}
              data-color={farbe}
              size="small"
              onPointerDown={event => handlePointerDown(event, slot)}
              onPointerEnter={() => handlePointerEnter(slot)}
              onClick={() => updateByTap(slot)}
              aria-pressed={isStart || isEnd || isInRange}
            >
              {WEEKDAY_SLOTS[slot % 7].short}
            </DBButton>
          );
        })}
      </div>

      <input type="hidden" id={`${startId}Tag`} value={startValue.tag} readOnly />
      <input type="hidden" id={`${endId}Tag`} value={endValue.tag} readOnly />
      {startHasNwoche ? (
        <input type="checkbox" id={`${startId}Nwoche`} checked={startNwocheState} hidden readOnly />
      ) : null}
      <input type="checkbox" id={`${endId}Nwoche`} checked={endValue.Nwoche} hidden readOnly />
    </div>
  );
};

/**
 * Erzeugt das Eingabefeld für den Namen der Vorgabe.
 *
 * @param row - Bestehende Zeile (Bearbeiten) oder die Tabelle (Hinzufügen, leeres Feld).
 * @returns Das Pflichtfeld `#Name`.
 * @throws {Error} Wenn die Spalte "Name" fehlt.
 */
const createNameElement = (row: Row<IVorgabenUvorgabenB> | CustomTable<IVorgabenUvorgabenB>) => {
  const column = row.columns.array.find(column => column.name === 'Name');
  if (!column) throw Error(`Spalte "Name" nicht gefunden`);

  const value: string = row instanceof Row ? (row.cells[column.name] as string) : '';

  return (
    <MyInput divClass="sp-12" required type={column.type} id={column.name} name={column.title} value={value}>
      {column.title}
    </MyInput>
  );
};
/**
 * Erzeugt eine Checkbox für eine boolesche Spalte der Vorgabe.
 *
 * @param row - Bestehende Zeile (Bearbeiten) oder die Tabelle (Hinzufügen, nicht angehakt).
 * @param columnName - Name der booleschen Spalte; Id und Beschriftung der Checkbox stammen aus ihr.
 * @returns Die Checkbox.
 * @throws {Error} Wenn die Spalte fehlt.
 */
const createcheckboxElement = (
  row: Row<IVorgabenUvorgabenB> | CustomTable<IVorgabenUvorgabenB>,
  columnName: string,
) => {
  const column = row.columns.array.find(column => column.name === columnName);
  if (!column) throw Error(`Spalte ${columnName} nicht gefunden`);

  const isChecked: boolean = row instanceof Row ? (row.cells?.[column.name] as boolean) : false;

  return (
    <div>
      <MyCheckbox id={column.name} checked={isChecked}>
        {column.title}
      </MyCheckbox>
    </div>
  );
};

/**
 * Erzeugt den Wochentag-Bereichswähler für ein Start-/Ende-Spaltenpaar.
 *
 * @param row - Bestehende Zeile (Bearbeiten) oder die Tabelle (Hinzufügen, Standard Mo bis Fr).
 * @param startColumnName - Name der Start-Spalte.
 * @param endColumnName - Name der Ende-Spalte.
 * @param startHasNwoche - Ob der Start in der zweiten Woche liegen kann.
 * @param label - Überschrift des Bereichswählers.
 * @returns Der `WeekdayRangeSelector` mit den Anfangswerten aus den beiden Spalten.
 * @throws {Error} Wenn eine der Spalten fehlt.
 */
const createRangeElement = (
  row: Row<IVorgabenUvorgabenB> | CustomTable<IVorgabenUvorgabenB>,
  startColumnName: string,
  endColumnName: string,
  startHasNwoche: boolean,
  label: string,
) => {
  const startColumn = row.columns.array.find(column => column.name === startColumnName);
  const endColumn = row.columns.array.find(column => column.name === endColumnName);
  if (!startColumn || !endColumn) throw Error(`Spalten ${startColumnName}/${endColumnName} nicht gefunden`);

  const startValue: vorgabenBElement =
    row instanceof Row ? (row.cells?.[startColumn.name] as vorgabenBElement) : { tag: 1 };
  const endValue: vorgabenBElement =
    row instanceof Row ? (row.cells?.[endColumn.name] as vorgabenBElement) : { tag: 5, Nwoche: false };

  return (
    <WeekdayRangeSelector
      startId={startColumn.name}
      endId={endColumn.name}
      label={label}
      startHasNwoche={startHasNwoche}
      initialStart={startValue}
      initialEnd={endValue}
    />
  );
};

// ─── Schichten-Konfiguration (aktive Schichten + optionale per-Wochentag-Overrides) ───

type SchichtenConfigState = {
  schichten: BereitschaftSchichtTyp[];
  schichtenOverrides: IVorgabenUvorgabenB['schichtenOverrides'];
};

let _veSchichtenState: SchichtenConfigState | null = null;
/**
 * Liefert den Schichten-Zustand des offenen Modals (Modul-State, den `SchichtenConfigSection` pflegt und der Submit-Handler liest).
 *
 * @returns Der zuletzt gesetzte Schichten-Zustand oder `null`, wenn noch kein Modal geöffnet wurde.
 */
const getVorgabenBSchichtenState = (): SchichtenConfigState | null => _veSchichtenState;

type SchichtenConfigSectionProps = {
  aZ: IVorgabenUaZ | undefined;
  initialSchichten: BereitschaftSchichtTyp[];
  initialOverrides: IVorgabenUvorgabenB['schichtenOverrides'];
  nachtStart: vorgabenBElement;
  nachtEnde: vorgabenBElement;
};

/**
 * Konfiguration der aktiven Schichten samt Nachtschicht-Zeitraum und Wochentag-Overrides.
 * Spiegelt jede Änderung per Effekt in den Modul-State `_veSchichtenState`.
 *
 * @param props - `aZ` (Arbeitszeit-Vorgaben; bestimmt die wählbaren Schichten), Anfangswerte für Schichten und Overrides sowie Beginn/Ende der Nachtschicht.
 */
const SchichtenConfigSection: FC<SchichtenConfigSectionProps> = ({
  aZ,
  initialSchichten,
  initialOverrides,
  nachtStart,
  nachtEnde,
}: SchichtenConfigSectionProps) => {
  const [schichten, setSchichten] = useState<BereitschaftSchichtTyp[]>(initialSchichten);
  const [overrides, setOverrides] = useState<NonNullable<IVorgabenUvorgabenB['schichtenOverrides']>>(
    initialOverrides ?? {},
  );

  useEffect(() => {
    const cleaned = Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== undefined));
    _veSchichtenState = {
      schichten,
      schichtenOverrides: Object.keys(cleaned).length > 0 ? cleaned : undefined,
    };
  }, [schichten, overrides]);

  const optionalSchichten: BereitschaftSchichtTyp[] = [
    ...(aZ?.spaet?.aktiv ? (['spaet'] as BereitschaftSchichtTyp[]) : []),
    ...(aZ?.nacht?.aktiv ? (['nacht'] as BereitschaftSchichtTyp[]) : []),
    ...(aZ?.sonder?.aktiv ? (['sonder'] as BereitschaftSchichtTyp[]) : []),
  ];

  /**
   * Schaltet eine optionale Schicht in der Auswahl an oder aus.
   *
   * @param typ - Schichttyp.
   * @param checked - `true` aktiviert die Schicht, `false` deaktiviert sie.
   */
  const toggleSchicht = (typ: BereitschaftSchichtTyp, checked: boolean): void => {
    setSchichten(prev => (checked ? [...prev.filter(s => s !== typ), typ] : prev.filter(s => s !== typ)));
  };

  const nachtAktiv = schichten.includes('nacht');

  return (
    <Fragment>
      <div>
        <DBInfotext showIcon={false} className="gruppe__titel">
          <strong>Aktive Schichten</strong>
        </DBInfotext>
        <DBStack direction="row" wrap gap="medium">
          <DBCheckbox size="small" id="schicht-frueh" label={SCHICHT_LABELS.frueh} checked disabled />
          {optionalSchichten.map(typ => (
            <DBCheckbox
              key={typ}
              size="small"
              id={`schicht-${typ}`}
              label={SCHICHT_LABELS[typ]}
              checked={schichten.includes(typ)}
              onChange={e => toggleSchicht(typ, (e.target as HTMLInputElement).checked)}
            />
          ))}
        </DBStack>
      </div>

      {nachtAktiv && (
        <Gruppe titel="Nachtschicht-Zeitraum">
          <div className="raster abstand-2">
            <WeekdayRangeSelector
              startId="beginnN"
              endId="endeN"
              label="Nachtschicht"
              startHasNwoche={true}
              initialStart={nachtStart}
              initialEnd={nachtEnde}
            />
          </div>
        </Gruppe>
      )}

      <SchichtOverrideEditor
        aZ={aZ}
        schichten={schichten}
        overrides={overrides}
        onChange={ov => setOverrides(ov ?? {})}
      />
    </Fragment>
  );
};

/**
 * Öffnet das Modal zum Anlegen oder Bearbeiten einer Bereitschafts-Vorgabe (`VorgabenB`).
 *
 * @param row - Bestehende Zeile (Bearbeiten) oder die Tabelle (Hinzufügen).
 * @param titel - Titel des Modals.
 * @throws {Error} Wenn das Formular nach dem Rendern nicht referenziert werden kann.
 */
export default function EditorModalVE(
  row: Row<IVorgabenUvorgabenB> | CustomTable<IVorgabenUvorgabenB>,
  titel: string,
): void {
  const ref = createRef<HTMLFormElement>();

  const aZ = Storage.get<IVorgabenU>('VorgabenU')?.Arbeitszeit;

  const initialSchichten: BereitschaftSchichtTyp[] =
    row instanceof Row
      ? ((row.cells.schichten as BereitschaftSchichtTyp[] | undefined) ??
        (row.cells.nacht ? (['frueh', 'nacht'] as BereitschaftSchichtTyp[]) : (['frueh'] as BereitschaftSchichtTyp[])))
      : (['frueh'] as BereitschaftSchichtTyp[]);

  const initialOverrides: IVorgabenUvorgabenB['schichtenOverrides'] =
    row instanceof Row ? (row.cells.schichtenOverrides as IVorgabenUvorgabenB['schichtenOverrides']) : undefined;

  const nachtStart: vorgabenBElement =
    row instanceof Row ? (row.cells.beginnN as vorgabenBElement) : { tag: 7, Nwoche: false };
  const nachtEnde: vorgabenBElement =
    row instanceof Row ? (row.cells.endeN as vorgabenBElement) : { tag: 4, Nwoche: false };

  // Modul-State vorab setzen, falls Submit vor dem ersten Render-Effekt ausgelöst wird.
  _veSchichtenState = { schichten: initialSchichten, schichtenOverrides: initialOverrides };

  const modal = showModal<IVorgabenUvorgabenB>(
    <MyFormModal
      myRef={ref}
      title={titel}
      submitText={row instanceof Row ? 'Speichern' : undefined}
      helpContext="modal.einstellungen.ve"
      onSubmit={onSubmit()}
    >
      <MyModalBody>
        {createNameElement(row)}
        {createcheckboxElement(row, 'standard')}
        <div>
          <DBDivider width="full" margin="none" />
        </div>
        {createRangeElement(row, 'beginnB', 'endeB', false, 'Bereitschaft')}
        <div>
          <DBDivider width="full" margin="none" />
        </div>
        <SchichtenConfigSection
          aZ={aZ}
          initialSchichten={initialSchichten}
          initialOverrides={initialOverrides}
          nachtStart={nachtStart}
          nachtEnde={nachtEnde}
        />
      </MyModalBody>
    </MyFormModal>,
  );

  if (ref.current === null) throw new Error('referenz nicht gesetzt');
  const form = ref.current;

  modal.row = row;

  /**
   * Erzeugt den Submit-Handler: liest die Formularwerte, setzt bei "Standard" alle anderen Zeilen zurück, schreibt die Zeile bzw. fügt sie hinzu, schließt das Modal und speichert.
   *
   * @returns Submit-Handler des Formulars.
   */
  function onSubmit(): (event: SubmitEvent<HTMLFormElement>) => void {
    return (event: SubmitEvent<HTMLFormElement>): void => {
      if (!(form instanceof HTMLFormElement)) return;
      if (form.checkValidity && !form.checkValidity()) return;
      event.preventDefault();

      const row = modal.row;
      if (!row) throw new Error('Row nicht gefunden');
      const table: CustomTable<IVorgabenUvorgabenB> = row instanceof Row ? row.CustomTable : row;

      const beginnBTag = Number(form.querySelector<HTMLInputElement>('#beginnBTag')?.value ?? NaN);
      const endeBTag = Number(form.querySelector<HTMLInputElement>('#endeBTag')?.value ?? NaN);
      const endeBNwoche = form.querySelector<HTMLInputElement>('#endeBNwoche')?.checked ?? false;
      const nameN = form.querySelector<HTMLInputElement>('#Name')?.value ?? '';
      const standard = form.querySelector<HTMLInputElement>('#standard')?.checked ?? false;

      const configState = getVorgabenBSchichtenState();
      const schichten: BereitschaftSchichtTyp[] = configState?.schichten ?? ['frueh'];
      const schichtenOverrides = configState?.schichtenOverrides;
      const nacht = schichten.includes('nacht');

      const beginnNTag = Number(form.querySelector<HTMLInputElement>('#beginnNTag')?.value ?? NaN);
      const endeNTag = Number(form.querySelector<HTMLInputElement>('#endeNTag')?.value ?? NaN);
      const beginnNNwoche = form.querySelector<HTMLInputElement>('#beginnNNwoche')?.checked ?? false;
      const endeNNwoche = form.querySelector<HTMLInputElement>('#endeNNwoche')?.checked ?? false;

      const values: IVorgabenUvorgabenB = {
        Name: nameN,
        beginnB: { tag: beginnBTag },
        endeB: { tag: endeBTag, Nwoche: endeBNwoche },
        schichten,
        ...(schichtenOverrides ? { schichtenOverrides } : {}),
        nacht,
        beginnN:
          nacht && !Number.isNaN(beginnNTag)
            ? { tag: beginnNTag, Nwoche: beginnNNwoche }
            : { tag: beginnBTag, Nwoche: false },
        endeN:
          nacht && !Number.isNaN(endeNTag)
            ? { tag: endeNTag, Nwoche: endeNNwoche }
            : { tag: endeBTag, Nwoche: endeBNwoche },
        standard: standard ? true : undefined,
      };
      if (standard) {
        let ft: CustomTable<IVorgabenUvorgabenB>;
        let newStandard: Row<IVorgabenUvorgabenB> | null;
        if (row instanceof Row) [ft, newStandard] = [row.CustomTable, row];
        else if (row instanceof CustomTable) [ft, newStandard] = [row, null];
        else throw new Error('CustomTable nicht gefunden');
        setStandard(ft, newStandard);
      }
      if (row instanceof Row) row.val(values);
      else row.rows.add(values);

      schliesseModal();
      markiereEinstellungenOffen();
      saveTableDataVorgabenU(table);
    };
    /**
     * Setzt `standard` nur an der übergebenen Zeile und entfernt es von allen anderen.
     *
     * @param ft - Tabelle der Vorgaben.
     * @param newStandard - Zeile, die Standard wird; `null` bei einer noch nicht angelegten Zeile.
     */
    function setStandard(ft: CustomTable<IVorgabenUvorgabenB>, newStandard: Row<IVorgabenUvorgabenB> | null): void {
      const rows = ft.getRows();

      for (const key in rows) {
        const value = rows[key].cells;
        if (newStandard && newStandard === rows[key]) {
          value.standard = true;
          rows[key].val(value);
        } else if (value.standard) {
          delete value.standard;
          rows[key].val(value);
        }
      }
    }
  }
}
