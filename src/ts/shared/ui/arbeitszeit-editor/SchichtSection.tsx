import { type JSX, useRef, useState } from 'react';

import { DBButton, DBHeadingH5, DBInfotext, DBStack, DBTag, DBTooltip } from '@db-ux/react-core-components';
import { DbFeld } from '@/shared/ui/form/DbFeld';
import { Gruppe } from '@/shared/ui/gruppe/Gruppe';
import type { IPerWeekdaySchicht, SchichtBase } from '@/types';
import { groupBySchedule, isOvernightSchicht } from '@/shared/lib/schicht/resolveSchichtDay';

const DAY_LABELS = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;
const DEFAULT_REGELARBEITSTAGE = [1, 2, 3, 4, 5];

/**
 * Vergleicht Beginn, Ende und Pause zweier Zeitangaben.
 *
 * @param a - Erste Zeitangabe.
 * @param b - Zweite Zeitangabe.
 * @returns `true`, wenn alle drei Werte gleich sind.
 */
function gleicheZeiten(a: SchichtBase, b: SchichtBase): boolean {
  return a.beginn === b.beginn && a.ende === b.ende && a.pause === b.pause;
}

/**
 * Editor einer Schicht je Wochentag: Regelarbeitstage, Zeitgruppen (Standard und Abweichungen) und Anlegen neuer Zeitvarianten. Ist auch im `SchichtOverrideEditor` im Einsatz.
 *
 * @param props - `title` (leer = keine Überschrift), `schicht` und `onChange`.
 */
export function SchichtSection({
  title,
  schicht,
  onChange,
}: {
  title: string;
  schicht: IPerWeekdaySchicht;
  onChange: (s: IPerWeekdaySchicht) => void;
}): JSX.Element {
  const regelarbeitstage = schicht.regelarbeitstage?.length ? schicht.regelarbeitstage : DEFAULT_REGELARBEITSTAGE;
  const groups = groupBySchedule(schicht);

  const [addingOverride, setAddingOverride] = useState(false);
  const [newDays, setNewDays] = useState<number[]>([]);
  const [newConfig, setNewConfig] = useState<SchichtBase>(schicht.default);

  /**
   * Schaltet einen Regelarbeitstag um. Entspricht das Ergebnis Mo-Fr, wird `regelarbeitstage` als Standard weggelassen.
   *
   * @param day - Wochentag 1 (Mo) bis 7 (So).
   */
  const toggleDay = (day: number): void => {
    const rat = schicht.regelarbeitstage?.length ? schicht.regelarbeitstage : DEFAULT_REGELARBEITSTAGE;
    const newRat = rat.includes(day) ? rat.filter(d => d !== day) : [...rat, day].sort((a, b) => a - b);
    onChange({
      ...schicht,
      regelarbeitstage:
        newRat.length === 5 && newRat.every((d, i) => d === DEFAULT_REGELARBEITSTAGE[i]) ? undefined : newRat,
    });
  };

  /**
   * Übernimmt geänderte Zeiten einer Gruppe. Betrifft sie den Standard, wird `default` ersetzt und Abweichungen, die danach gleich sind, entfallen; sonst wird je Tag nur der Unterschied zum Standard als Override gespeichert.
   *
   * @param days - Wochentage der bearbeiteten Gruppe.
   * @param updatedConfig - Neue Zeiten der Gruppe.
   */
  const updateGroup = (days: number[], updatedConfig: SchichtBase): void => {
    const newSchicht = { ...schicht };

    const isDefaultGroup = days.every(d => {
      const override = schicht.overrides?.[d as keyof NonNullable<IPerWeekdaySchicht['overrides']>];
      return !override;
    });

    if (isDefaultGroup) {
      newSchicht.default = updatedConfig;
      if (newSchicht.overrides) {
        const cleaned = { ...newSchicht.overrides };
        for (const key of Object.keys(cleaned) as unknown as Array<keyof NonNullable<typeof cleaned>>) {
          const ov = cleaned[key];
          if (!ov) continue;
          const resolved = { ...updatedConfig, ...ov };
          if (
            resolved.beginn === updatedConfig.beginn &&
            resolved.ende === updatedConfig.ende &&
            resolved.pause === updatedConfig.pause
          ) {
            delete cleaned[key];
          }
        }
        newSchicht.overrides = Object.keys(cleaned).length > 0 ? cleaned : undefined;
      }
    } else {
      const newOverrides = { ...(schicht.overrides ?? {}) } as Record<number, Partial<SchichtBase>>;
      for (const day of days) {
        const override: Partial<SchichtBase> = {};
        if (updatedConfig.beginn !== newSchicht.default.beginn) override.beginn = updatedConfig.beginn;
        if (updatedConfig.ende !== newSchicht.default.ende) override.ende = updatedConfig.ende;
        if (updatedConfig.pause !== newSchicht.default.pause) override.pause = updatedConfig.pause;

        if (Object.keys(override).length > 0) {
          newOverrides[day] = override;
        } else {
          delete newOverrides[day];
        }
      }
      newSchicht.overrides =
        Object.keys(newOverrides).length > 0 ? (newOverrides as IPerWeekdaySchicht['overrides']) : undefined;
    }

    onChange(newSchicht);
  };

  /**
   * Speichert die Zeitvariante aus dem Anlege-Formular für die gewählten Tage (nur abweichende Felder) und setzt das Formular zurück. Ohne gewählte Tage passiert nichts.
   */
  const saveNewOverride = (): void => {
    if (newDays.length === 0) return;
    const newOverrides = { ...(schicht.overrides ?? {}) } as Record<number, Partial<SchichtBase>>;
    for (const day of newDays) {
      const override: Partial<SchichtBase> = {};
      if (newConfig.beginn !== schicht.default.beginn) override.beginn = newConfig.beginn;
      if (newConfig.ende !== schicht.default.ende) override.ende = newConfig.ende;
      if (newConfig.pause !== schicht.default.pause) override.pause = newConfig.pause;
      if (Object.keys(override).length > 0) newOverrides[day] = override;
    }
    onChange({
      ...schicht,
      overrides: Object.keys(newOverrides).length > 0 ? (newOverrides as IPerWeekdaySchicht['overrides']) : undefined,
    });
    setAddingOverride(false);
    setNewDays([]);
    setNewConfig(schicht.default);
  };

  /**
   * Entfernt die Overrides der Tage; sie fallen auf den Standard zurück.
   *
   * @param days - Wochentage, deren Abweichung entfällt.
   */
  const deleteOverride = (days: number[]): void => {
    const newOverrides = { ...(schicht.overrides ?? {}) } as Record<number, Partial<SchichtBase>>;
    for (const day of days) delete newOverrides[day];
    onChange({
      ...schicht,
      overrides: Object.keys(newOverrides).length > 0 ? (newOverrides as IPerWeekdaySchicht['overrides']) : undefined,
    });
  };

  /**
   * Prüft, ob die Gruppe eine löschbare Zeitvariante ist.
   *
   * @param days - Wochentage einer Gruppe.
   * @returns `true`, wenn mindestens ein Tag eine Abweichung vom Standard hat.
   */
  const isOverrideGroup = (days: number[]): boolean => days.some(d => d in (schicht.overrides ?? {}));

  return (
    <div>
      {title && <DBHeadingH5 data-text-spacing="true">{title}</DBHeadingH5>}
      <DBStack gap="x-small">
        <WeekdayChips regelarbeitstage={regelarbeitstage} onToggle={toggleDay} />
        <div>
          {groups.map(group => (
            <ScheduleGroupRow
              key={group.days.join(',')}
              days={group.days}
              config={group.config}
              defaultConfig={schicht.default}
              onUpdate={updatedConfig => updateGroup(group.days, updatedConfig)}
              onDelete={isOverrideGroup(group.days) ? () => deleteOverride(group.days) : undefined}
            />
          ))}
        </div>
        {addingOverride ? (
          <Gruppe titel="Neue Zeitvariante">
            <DBStack gap="x-small">
              <DBStack direction="row" gap="2x-small">
                {regelarbeitstage.map(day => (
                  <DBButton
                    key={day}
                    type="button"
                    variant={newDays.includes(day) ? 'brand' : 'outlined'}
                    size="small"
                    style={{ minWidth: '2.5rem' }}
                    onClick={() =>
                      setNewDays(prev => (prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]))
                    }
                  >
                    {DAY_LABELS[day]}
                  </DBButton>
                ))}
              </DBStack>
              <DBStack direction="row" alignment="center" gap="x-small" wrap>
                <DbFeld
                  type="time"
                  beschriftung="Beginn"
                  dicht
                  huelleStyle={{ width: '7rem' }}
                  value={newConfig.beginn}
                  onChange={e => setNewConfig(prev => ({ ...prev, beginn: e.target.value }))}
                />
                <span>–</span>
                <DbFeld
                  type="time"
                  beschriftung="Ende"
                  dicht
                  huelleStyle={{ width: '7rem' }}
                  value={newConfig.ende}
                  onChange={e => setNewConfig(prev => ({ ...prev, ende: e.target.value }))}
                />
                {isOvernightSchicht(newConfig) && (
                  <DBTag semantic="neutral" emphasis="strong" style={{ fontSize: '0.65rem' }}>
                    +1 Tag
                  </DBTag>
                )}
                <DBStack direction="row" alignment="center" gap="2x-small">
                  <DbFeld
                    type="number"
                    beschriftung="Pause in Minuten"
                    dicht
                    feldKlasse="feld-zentriert"
                    huelleStyle={{ width: '4rem' }}
                    value={newConfig.pause}
                    min={0}
                    step={5}
                    onChange={e => setNewConfig(prev => ({ ...prev, pause: Number(e.target.value) }))}
                  />
                  <DBInfotext showIcon={false}>min</DBInfotext>
                </DBStack>
              </DBStack>
              <DBStack direction="row" justifyContent="end" gap="x-small">
                <DBButton
                  type="button"
                  variant="outlined"
                  size="small"
                  onClick={() => {
                    setAddingOverride(false);
                    setNewDays([]);
                  }}
                >
                  Abbrechen
                </DBButton>
                <DBButton
                  type="button"
                  variant="brand"
                  size="small"
                  onClick={saveNewOverride}
                  disabled={newDays.length === 0}
                >
                  Übernehmen
                </DBButton>
              </DBStack>
            </DBStack>
          </Gruppe>
        ) : (
          <DBStack alignment="start">
            <DBButton
              type="button"
              variant="outlined"
              size="small"
              icon="plus"
              onClick={() => {
                setAddingOverride(true);
                setNewConfig(schicht.default);
              }}
            >
              Zeitvariante
            </DBButton>
          </DBStack>
        )}
      </DBStack>
    </div>
  );
}

/**
 * Wochentag-Schalter Mo bis So für die Regelarbeitstage.
 *
 * @param props - `regelarbeitstage` (aktive Tage 1-7) und `onToggle`.
 */
function WeekdayChips({
  regelarbeitstage,
  onToggle,
}: {
  regelarbeitstage: number[];
  onToggle: (day: number) => void;
}): JSX.Element {
  return (
    <DBStack direction="row" wrap gap="2x-small">
      {[1, 2, 3, 4, 5, 6, 7].map(day => (
        <DBButton
          key={day}
          type="button"
          variant={regelarbeitstage.includes(day) ? 'brand' : 'outlined'}
          size="small"
          style={{ minWidth: '2.5rem' }}
          onClick={() => onToggle(day)}
        >
          {DAY_LABELS[day]}
        </DBButton>
      ))}
    </DBStack>
  );
}

/**
 * Zeile einer Zeitgruppe: Anzeige mit Bearbeiten-Modus für Beginn, Ende und Pause bzw. "Arbeitsfrei". Die Eingabe wird beim
 * Verlassen der Zeile (also auch beim Klick auf "Speichern"), mit Enter und mit "Fertig" übernommen; unvollständige Zeiten
 * nicht. "Verwerfen" stellt den Stand beim Öffnen wieder her.
 *
 * @param props - `days`, `config` (`null` = arbeitsfrei), `defaultConfig`, `onUpdate` und optional `onDelete` (nur bei Abweichungen).
 */
function ScheduleGroupRow({
  days,
  config,
  defaultConfig,
  onUpdate,
  onDelete,
}: {
  days: number[];
  config: SchichtBase | null;
  defaultConfig: SchichtBase;
  onUpdate: (newConfig: SchichtBase) => void;
  onDelete?: () => void;
}): JSX.Element {
  const [editing, setEditing] = useState(false);
  const [local, setLocal] = useState<SchichtBase>(config ?? defaultConfig);
  const beimOeffnen = useRef<SchichtBase>(local);
  // Nach "Verwerfen" darf das `blur` des verschwindenden Felds den Entwurf nicht doch noch übernehmen.
  const verworfen = useRef(false);

  const dayLabel = days.map(d => DAY_LABELS[d]).join(' ');
  const overnight = config ? isOvernightSchicht(config) : false;

  if (config === null) {
    return (
      <DBStack direction="row" alignment="center" justifyContent="space-between" className="schicht-zeile">
        <DBInfotext showIcon={false}>
          <strong>{dayLabel}</strong>
        </DBInfotext>
        <DBInfotext showIcon={false}>
          <em>Arbeitsfrei</em>
        </DBInfotext>
      </DBStack>
    );
  }

  if (editing) {
    /** Übernimmt den Entwurf, sofern vollständig und geändert. */
    const uebernehmen = (): void => {
      if (verworfen.current || !local.beginn || !local.ende || gleicheZeiten(local, config)) return;
      onUpdate(local);
    };

    return (
      <div
        className="schicht-zeile"
        onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) uebernehmen();
        }}
        onKeyDown={e => {
          // Sonst schickt Enter im Feld das umgebende Formular ab, bevor die Zeile übernommen ist.
          if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
          e.preventDefault();
          uebernehmen();
          setEditing(false);
        }}
      >
        <DBStack gap="x-small">
          <DBStack direction="row" justifyContent="center" alignment="center" gap="x-small">
            <strong>{dayLabel}</strong>
            {isOvernightSchicht(local) && (
              <DBTag semantic="neutral" emphasis="strong" style={{ fontSize: '0.65rem' }}>
                +1 Tag
              </DBTag>
            )}
          </DBStack>
          {/* Kein Umbruch: auf schmalen Geraeten schrumpfen die Felder. */}
          <DBStack direction="row" alignment="end" justifyContent="center" gap="2x-small">
            <DbFeld
              type="time"
              beschriftung="Beginn"
              beschriftungZeigen
              dicht
              huelleStyle={{ flex: '0 1 7rem', minWidth: 0 }}
              value={local.beginn}
              onChange={e => setLocal(prev => ({ ...prev, beginn: e.target.value }))}
            />
            <DbFeld
              type="time"
              beschriftung="Ende"
              beschriftungZeigen
              dicht
              huelleStyle={{ flex: '0 1 7rem', minWidth: 0 }}
              value={local.ende}
              onChange={e => setLocal(prev => ({ ...prev, ende: e.target.value }))}
            />
            <DbFeld
              type="number"
              beschriftung="Pause (min)"
              beschriftungZeigen
              dicht
              feldKlasse="feld-zentriert"
              huelleStyle={{ flex: '0 1 6rem', minWidth: 0 }}
              value={local.pause}
              min={0}
              step={5}
              onChange={e => setLocal(prev => ({ ...prev, pause: Number(e.target.value) }))}
            />
          </DBStack>
          <DBStack direction="row" justifyContent="center" gap="x-small">
            <DBButton
              type="button"
              variant="outlined"
              size="small"
              // Ohne Fokuswechsel kein `blur`, das den Entwurf vor dem Verwerfen übernimmt.
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                verworfen.current = true;
                if (!gleicheZeiten(config, beimOeffnen.current)) onUpdate(beimOeffnen.current);
                setEditing(false);
              }}
            >
              Verwerfen
            </DBButton>
            <DBButton
              type="button"
              variant="brand"
              size="small"
              onClick={() => {
                uebernehmen();
                setEditing(false);
              }}
            >
              Fertig
            </DBButton>
          </DBStack>
        </DBStack>
      </div>
    );
  }

  return (
    <DBStack direction="row" alignment="center" gap="none" className="schicht-zeile">
      <DBButton
        type="button"
        className="schicht-zeile__knopf"
        variant="ghost"
        iconTrailing="pen"
        onClick={() => {
          setLocal(config);
          beimOeffnen.current = config;
          verworfen.current = false;
          setEditing(true);
        }}
      >
        <strong style={{ minWidth: '5rem' }}>{dayLabel}</strong>
        <span className="schicht-zeile__zeit">
          {config.beginn} – {config.ende}
        </span>
        {overnight && (
          <DBTag semantic="neutral" emphasis="strong" style={{ fontSize: '0.65rem' }}>
            +1 Tag
          </DBTag>
        )}
        <DBInfotext showIcon={false}>{config.pause > 0 ? `${config.pause} min` : 'keine Pause'}</DBInfotext>
      </DBButton>
      {onDelete && (
        <DBButton type="button" data-color="critical" variant="ghost" size="small" icon="bin" noText onClick={onDelete}>
          <DBTooltip>Zeitvariante löschen</DBTooltip>
        </DBButton>
      )}
    </DBStack>
  );
}
