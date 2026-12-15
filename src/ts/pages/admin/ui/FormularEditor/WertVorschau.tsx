import { pruefeFormatPassung } from '@/shared/lib/pdf/formatPassung';
import type { FormatEingabe } from '@/shared/lib/pdf/formatEingaben';

const MAX_ROH = 48;

/**
 * Rohwert als kurzer Text für die Anzeige (Zeichenketten unverändert, sonst JSON; lange Werte gekürzt).
 *
 * @param roh - Rohwert aus den Nutzdaten.
 * @returns Anzeigetext.
 */
function rohAnzeige(roh: unknown): string {
  const text = roh instanceof Date ? roh.toISOString() : typeof roh === 'string' ? roh : (JSON.stringify(roh) ?? '');
  return text.length > MAX_ROH ? `${text.slice(0, MAX_ROH - 1)}…` : text;
}

/**
 * Gerenderter Beispielwert unter einem Eintrag; leere Werte werden als solche kenntlich gemacht. Mit `eingaben`
 * steht darunter je Format der Abgleich "Eingabe → Ausgabe" samt Hinweis, wenn das Format zur Eingabe nicht passt
 * (nie blockierend, nur Hinweis).
 *
 * @param props - `text` ist der anzuzeigende Wert, `eingaben` die Rohwert/Format-Paare des Eintrags.
 */
export function WertVorschau({ text, eingaben }: { text: string; eingaben?: FormatEingabe[] }) {
  return (
    <>
      <div className="zelle-klein farbe-gedaempft ohne-luft-unten">
        Vorschau:{' '}
        {text === '' ? <em className="farbe-gedaempft">(leer)</em> : <span className="schrift-mono">{text}</span>}
      </div>
      {eingaben?.map((eingabe, i) => {
        const passung = pruefeFormatPassung(eingabe.roh, eingabe.format);
        return (
          <div key={i} className="zelle-klein farbe-gedaempft ohne-luft-unten" data-testid="format-vergleich">
            {eingabe.quelle ? `${eingabe.quelle}: ` : 'Eingabe '}
            <span className="schrift-mono">{passung.art === 'leer' ? '(leer)' : rohAnzeige(eingabe.roh)}</span> (
            {passung.artText}) →{' '}
            <span className="schrift-mono">{passung.ausgabe === '' ? '(leer)' : passung.ausgabe}</span>
            {passung.hinweis && (
              <div className={passung.stufe === 'warnung' ? 'farbe-warnung' : 'farbe-gedaempft'} role="note">
                {passung.stufe === 'warnung' ? '⚠ ' : ''}
                {passung.hinweis}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
