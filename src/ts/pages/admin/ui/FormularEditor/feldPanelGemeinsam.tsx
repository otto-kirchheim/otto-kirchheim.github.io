import { useState, type ComponentProps, type ReactNode } from 'react';

import type { Ausrichtung, Drehung, Format } from '@otto-kirchheim/nebengeld-shared';
import { FormatEingabe } from './FormatEingabe';
import { DBButton, DBCheckbox, DBTooltip, DBStack } from '@db-ux/react-core-components';
import { DbAuswahl, DbFeld } from '@/shared/ui/form/DbFeld';

/**
 * Ausklappbarer Abschnitt (natives `<details>`, kein State) -- hält die lange Editor-Spalte
 * (Felder / Spalten / Sonderzeilen …) übersichtlich. `titel` steht in der `<summary>`, optional
 * mit `zusatz` rechts (z.B. Anzahl oder ein „+"-Knopf). `offen` = anfangs aufgeklappt.
 *
 * @param props - `titel`, `zusatz`, `offen` und `children` (Inhalt des Abschnitts).
 */
export function Abschnitt({
  titel,
  zusatz,
  offen,
  children,
}: {
  titel: ReactNode;
  zusatz?: ReactNode;
  offen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="klapp-abschnitt rahmen-box hinterlegt-1 luft-unten-xs" open={offen}>
      <summary className="zelle-klein fett summary-zeile">
        <span className="klapp-pfeil" aria-hidden="true">
          ▸
        </span>
        <span className="waechst">{titel}</span>
        {zusatz}
      </summary>
      <div className="luft-oben-xs">{children}</div>
    </details>
  );
}

/**
 * Ein einzelner ausklappbarer Eintrag (Feld / Spalte): zugeklappt nur `titel`, aufgeklappt der
 * ganze Editor darunter. `aktionen` (Scharf-Knopf, Löschen …) stehen rechts in der `<summary>` und
 * bleiben immer sichtbar/bedienbar. Ihr Klick klappt NICHT um: der Wrapper ruft `preventDefault()`,
 * das die Standardaktion des `<summary>`-Klicks (das Umklappen) unterdrückt -- Reacts
 * `stopPropagation` reicht dafür nicht, weil das native Toggle nicht über einen Listener läuft.
 * Deshalb gehören in `aktionen` nur `<button>`s, KEINE `<input>`s (preventDefault schluckt dort den
 * Fokus-Klick) -- Koordinatenfelder o.ä. in `children` an den Anfang setzen.
 * `offen` erzwingt aufgeklappt (z.B. wenn der Eintrag gerade scharf geschaltet ist); ist es
 * `false`/`undefined`, entscheidet der Nutzer per Klick.
 *
 * @param props - `titel`, `aktionen` (nur `<button>`s), `offen` und `children` (Editor-Inhalt).
 */
export function KlappZeile({
  titel,
  aktionen,
  offen,
  children,
}: {
  titel: ReactNode;
  aktionen?: ReactNode;
  offen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="klapp-zeile rahmen-box luft-unten-2xs" open={offen || undefined}>
      <summary className="summary-zeile summary-zeile--eng">
        <span className="klapp-pfeil zelle-klein" aria-hidden="true">
          ▸
        </span>
        <span className="zelle-klein abschneiden waechst">{titel}</span>
        {aktionen !== undefined && (
          <span className="summary-zeile summary-zeile--eng" role="presentation" onClick={e => e.preventDefault()}>
            {aktionen}
          </span>
        )}
      </summary>
      <div className="luft-oben-xs">{children}</div>
    </details>
  );
}

/**
 * Knopf zum Scharfschalten eines Eintrags: nur Icon mit Tooltip, hervorgehoben solange aktiv.
 *
 * @param props - `aktiv` ob scharf geschaltet, `onClick` Umschalter, `titel` optionaler Tooltip-Text (Standard: Hinweis zum Rechteck-Aufziehen).
 */
export function ScharfButton({ aktiv, onClick, titel }: { aktiv: boolean; onClick: () => void; titel?: string }) {
  return (
    <DBButton
      type="button"

      variant={aktiv ? 'filled' : 'outlined'}
      data-color={aktiv ? 'critical' : undefined}
      size="small"
      icon={aktiv ? 'location_crosshairs' : 'resize'}
      noText
      onClick={onClick}
    >
      <DBTooltip>{titel ?? 'Rechteck auf dem PDF aufziehen, um Position und Zellbreite zu setzen'}</DBTooltip>
    </DBButton>
  );
}

/**
 * Zahleneingabe. `step="any"` ist Absicht: Koordinaten entstehen beim Ziehen als Kommazahlen, und
 * ein festes Raster ließe das Formular alles dazwischen beim Absenden als ungültig abweisen.
 * Zählwerte wie „Zeilen" setzen dagegen `ganzzahl` (und `min`), weil eine halbe oder nicht positive
 * Kapazität sinnlos ist und der Server sie ablehnt.
 *
 * @param props - `label`, `wert` (`undefined` = leer), `onChange` (`undefined` bei leerem Feld),
 *   `ganzzahl` rundet Eingaben, `min` untere Grenze.
 */
export function ZahlFeld({
  label,
  wert,
  onChange,
  ganzzahl,
  min,
}: {
  label: string;
  wert: number | undefined;
  onChange: (v: number | undefined) => void;
  ganzzahl?: boolean;
  min?: number;
}) {
  /**
   * Wendet Rundung (`ganzzahl`) und Untergrenze (`min`) auf eine Eingabe an.
   *
   * @param v - Eingegebene Zahl.
   * @returns Begrenzter Wert.
   */
  const begrenzt = (v: number): number => {
    const gerundet = ganzzahl ? Math.round(v) : v;
    return min === undefined ? gerundet : Math.max(gerundet, min);
  };

  return (
    <div>
      <DbFeld
        beschriftung={label}
        beschriftungZeigen
        dicht
        type="number"
        step={ganzzahl ? 1 : 'any'}
        min={min}
        value={wert === undefined ? '' : Number(wert.toFixed(2))}
        onChange={e => {
          const v = e.target.value;
          onChange(v === '' ? undefined : begrenzt(Number(v)));
        }}
      />
    </div>
  );
}

/**
 * Nachjustieren der gezogenen Zelle -- freihändig gezogene Rechtecke treffen selten exakt dieselbe
 * Höhe wie das Feld daneben, deshalb sind alle vier Kanten auch direkt eingebbar. Zugeklappt zeigt
 * ein Knopf die gerundeten Werte, aufgeklappt erscheinen die Eingabefelder.
 *
 * @typeParam T - Zelle mit Koordinaten (Feld oder Spalte).
 * @param props - `wert` die Zelle, `onChange` mit der geänderten Zelle, `nurX` blendet y/y2 aus.
 */
export function Zellkoordinaten<T extends { x: number; y?: number; x2?: number; y2?: number }>({
  wert,
  onChange,
  nurX,
}: {
  wert: T;
  onChange: (next: T) => void;
  /** Spalten haben keine eigene y-Lage -- die kommt aus dem Zeilenraster. */
  nurX?: boolean;
}) {
  const [offen, setOffen] = useState(false);
  const breite = wert.x2 === undefined ? null : Math.abs(wert.x2 - wert.x);
  const hoehe = wert.y === undefined || wert.y2 === undefined ? null : Math.abs(wert.y2 - wert.y);

  return (
    <>
      <DBButton
        type="button"
        className="zelle-klein farbe-gedaempft nowrap ohne-unterstrich"
        variant="ghost"
        size="small"
        iconTrailing={offen ? 'chevron_up' : 'chevron_down'}
        onClick={() => setOffen(o => !o)}
        title="Koordinaten bearbeiten"
      >
        x={wert.x.toFixed(0)}
        {wert.y !== undefined && `, y=${wert.y.toFixed(0)}`}
        {breite !== null && `, ${breite.toFixed(0)}${hoehe === null ? ' br.' : `×${hoehe.toFixed(0)}`}`}
      </DBButton>
      {offen && (
        <div className="raster volle-breite luft-oben-2xs abstand-1">
          <ZahlFeld label="x" wert={wert.x} onChange={v => onChange({ ...wert, x: v ?? 0 })} />
          <ZahlFeld label="x2" wert={wert.x2} onChange={v => onChange({ ...wert, x2: v })} />
          {!nurX && (
            <>
              <ZahlFeld label="y" wert={wert.y} onChange={v => onChange({ ...wert, y: v ?? 0 })} />
              <ZahlFeld label="y2" wert={wert.y2} onChange={v => onChange({ ...wert, y2: v })} />
            </>
          )}
        </div>
      )}
    </>
  );
}

const DREHUNGEN: { wert: Drehung; label: string }[] = [
  { wert: 0, label: 'waagerecht' },
  { wert: 90, label: '90° (von unten nach oben)' },
  { wert: 270, label: '270° (von oben nach unten)' },
  { wert: 180, label: '180° (auf dem Kopf)' },
];

/**
 * Schriftgröße, Auto-Verkleinerung, Umbruch, Ausrichtung, Format, Drehung und Schriftschnitt -- Felder wie Spalten.
 *
 * @typeParam T - Zelle mit den Darstellungs-Eigenschaften (Feld oder Spalte).
 * @param props - `wert` die Zelle, `onChange` mit der geänderten Zelle.
 */
export function DarstellungsFelder<
  T extends {
    size: number;
    autoGroesse?: boolean;
    umbruch?: boolean;
    align?: Ausrichtung;
    format?: Format;
    drehung?: Drehung;
    fett?: boolean;
    kursiv?: boolean;
    unterstrichen?: boolean;
  },
>({ wert, onChange }: { wert: T; onChange: (next: T) => void }) {
  return (
    <>
      {/* Schrift: Größe neben Fett/Kursiv/Unterstrichen. */}
      <div className="raster ausrichtung-mitte abstand-1">
        <div className="sp-3">
          <DbFeld
            beschriftung={wert.autoGroesse ? 'Maximale Schriftgröße' : 'Schriftgröße'}
            dicht
            type="number"
            title={wert.autoGroesse ? 'Maximale Schriftgröße' : 'Schriftgröße'}
            value={wert.size}
            onChange={e => onChange({ ...wert, size: Number(e.target.value) })}
          />
        </div>
        <div className="sp-3 ohne-luft-unten">
          <DBCheckbox
            size="small"
            label="Fett"
            checked={Boolean(wert.fett)}
            onChange={e => onChange({ ...wert, fett: (e.target as HTMLInputElement).checked || undefined })}
          />
        </div>
        <div className="sp-3 ohne-luft-unten">
          <DBCheckbox
            size="small"
            label="Kursiv"
            checked={Boolean(wert.kursiv)}
            onChange={e => onChange({ ...wert, kursiv: (e.target as HTMLInputElement).checked || undefined })}
          />
        </div>
        <div className="sp-3 ohne-luft-unten">
          <DBCheckbox
            size="small"
            label="Unterstr."
            checked={Boolean(wert.unterstrichen)}
            onChange={e => onChange({ ...wert, unterstrichen: (e.target as HTMLInputElement).checked || undefined })}
          />
        </div>
      </div>
      {/* Ausrichtung: Textausrichtung und Drehung steuern beide die Textrichtung in der Zelle. */}
      <div className="raster luft-oben-2xs abstand-1">
        <div className="sp-5">
          <DbAuswahl
            beschriftung="Ausrichtung"
            dicht
            value={wert.align ?? 'links'}
            onChange={e => onChange({ ...wert, align: e.target.value as Ausrichtung })}
          >
            <option value="links">links</option>
            <option value="zentriert">zentriert</option>
            <option value="rechts">rechts</option>
          </DbAuswahl>
        </div>
        <div className="sp-7">
          <DbAuswahl
            beschriftung="Textrichtung in der Zelle — 90° für schmale, hochkant beschriftete Felder"
            dicht
            title="Textrichtung in der Zelle — 90° für schmale, hochkant beschriftete Felder"
            value={String(wert.drehung ?? 0)}
            onChange={e => {
              const grad = Number((e.target as HTMLSelectElement).value) as Drehung;
              onChange({ ...wert, drehung: grad === 0 ? undefined : grad });
            }}
          >
            {DREHUNGEN.map(d => (
              <option key={d.wert} value={String(d.wert)}>
                {d.label}
              </option>
            ))}
          </DbAuswahl>
        </div>
      </div>
      {/* Format: eigene Zeile, unabhängig von Ausrichtung/Drehung. */}
      <div className="raster luft-oben-2xs abstand-1">
        <div>
          <FormatEingabe wert={wert.format} onChange={format => onChange({ ...wert, format })} />
        </div>
      </div>
      {/* Verhalten: Auto-Verkleinerung und Umbruch steuern beide, wie der Text in die Zelle passt. */}
      <DBStack direction="row" gap="small" className="luft-oben-2xs">
        <div>
          <DBCheckbox
            size="small"
            label="Schrift automatisch verkleinern"
            checked={Boolean(wert.autoGroesse)}
            onChange={e => onChange({ ...wert, autoGroesse: (e.target as HTMLInputElement).checked || undefined })}
          />
        </div>
        <div>
          <DBCheckbox
            size="small"
            label="Zeilenumbruch"
            checked={Boolean(wert.umbruch)}
            onChange={e => onChange({ ...wert, umbruch: (e.target as HTMLInputElement).checked || undefined })}
          />
        </div>
      </DBStack>
    </>
  );
}

/** Zerlegt eine Komma-Liste; leere Einträge fallen weg. */
const teileListe = (text: string): string[] =>
  text
    .split(',')
    .map(t => t.trim())
    .filter(Boolean);

/**
 * Eingabe für eine Komma-getrennte Liste. Gezeigt wird der getippte Text, solange er zur gespeicherten Liste passt --
 * ein direkt aus der Liste gebautes `value` verschluckte jedes frisch getippte Komma.
 *
 * @param props - `werte` die gespeicherte Liste, `onWerte` bei jeder Eingabe, sonst wie `DbFeld`.
 */
export function ListenFeld({
  werte,
  onWerte,
  ...props
}: Omit<ComponentProps<typeof DbFeld>, 'value' | 'onChange' | 'onBlur'> & {
  werte: readonly (string | number | boolean)[];
  onWerte: (werte: string[]) => void;
}) {
  const [entwurf, setEntwurf] = useState<string>();
  const gespeichert = werte.join(', ');
  return (
    <DbFeld
      {...props}
      value={entwurf !== undefined && teileListe(entwurf).join(', ') === gespeichert ? entwurf : gespeichert}
      onChange={e => {
        const text = (e.target as HTMLInputElement).value;
        setEntwurf(text);
        onWerte(teileListe(text));
      }}
      onBlur={() => setEntwurf(undefined)}
    />
  );
}

/**
 * Gespeicherter Verweis, den es nicht mehr gibt, als eigener Eintrag: ohne ihn zeigte die Auswahl stumm den ersten
 * vorhandenen, und dessen erneute Wahl änderte nichts.
 *
 * @param props - `wert` der gespeicherte Verweis, `vorhanden` die wählbaren Werte, `name` optional die Anzeige.
 */
export function FehlendOption({ wert, vorhanden, name }: { wert: string; vorhanden: string[]; name?: string }) {
  if (!wert || vorhanden.includes(wert)) return null;
  return <option value={wert}>{name ?? wert} (fehlt)</option>;
}
