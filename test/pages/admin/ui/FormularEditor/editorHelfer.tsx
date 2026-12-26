import { useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { render, setzeWert } from '@test/reactRender';
import type { Vorschau } from '@/pages/admin/ui/FormularEditor/feldPanelTypen';

/**
 * Rendert einen gesteuerten Editor mit eigenem Zustand: `onChange` rendert wie im FormularEditor neu.
 *
 * @param start - Anfangswert.
 * @param editor - Baut den Editor aus Wert und Setter.
 * @returns Container und Zugriff auf den zuletzt gemeldeten Wert.
 */
export function zeige<T>(start: T, editor: (wert: T, setze: (naechster: T) => void) => ReactNode) {
  const stand = { wert: start };
  function Huelle() {
    const [wert, setze] = useState(start);
    return editor(wert, naechster => {
      stand.wert = naechster;
      setze(naechster);
    });
  }
  const container = document.createElement('div');
  render(<Huelle />, container);
  return { container, stand };
}

/**
 * Alle Knöpfe mit genau diesem Text.
 *
 * @param wurzel - Suchbereich.
 * @param text - Beschriftung des Knopfs.
 * @returns Treffer in Dokumentreihenfolge.
 */
export function knoepfe(wurzel: ParentNode, text: string): HTMLButtonElement[] {
  return [...wurzel.querySelectorAll('button')].filter(b => b.textContent?.trim() === text);
}

/**
 * Klickt und rendert sofort neu (Klicks werden sonst erst im Microtask verarbeitet).
 *
 * @param element - Zu klickendes Element.
 */
export function klick(element: HTMLElement): void {
  flushSync(() => element.click());
}

/**
 * Wählt eine Option; React hört bei `<select>` auf `change`, nicht auf `input`.
 *
 * @param auswahl - Das `<select>`.
 * @param wert - Wert der Option.
 */
export function waehle(auswahl: HTMLSelectElement, wert: string): void {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(auswahl, wert);
  flushSync(() => auswahl.dispatchEvent(new Event('change', { bubbles: true })));
}

/** Vorschau ohne Beispielzeilen. */
export const leereVorschau = {
  daten: {},
  kontext: { $seite: {}, $bisher: {}, $laufend: {}, $alle: {}, seite: 1, seiten: 1, listen: {} },
} as unknown as Vorschau;

/**
 * Trägt einen Wert ein und verlässt das Feld (`onBlur`).
 *
 * @param feld - Eingabefeld.
 * @param wert - Neuer Text.
 */
export function tippeUndVerlasse(feld: HTMLInputElement, wert: string): void {
  flushSync(() => setzeWert(feld, wert));
  flushSync(() => feld.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
}
