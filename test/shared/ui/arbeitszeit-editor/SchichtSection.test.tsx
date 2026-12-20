import { afterEach, describe, expect, it, vi } from 'bun:test';

import { flushExtern, mount, unmount } from '@/shared/lib/react-root/reactRoot';
import { SchichtSection } from '@/shared/ui/arbeitszeit-editor/SchichtSection';
import type { IPerWeekdaySchicht } from '@/types';

const schicht: IPerWeekdaySchicht = { aktiv: true, default: { beginn: '07:00', ende: '15:00', pause: 30 } };

describe('SchichtSection: Zeitzeile', () => {
  const form = document.createElement('form');

  afterEach(() => {
    unmount(form);
    form.remove();
  });

  /**
   * Rendert die Schicht, öffnet die Zeile und ändert den Beginn.
   *
   * @param onChange - Mock für die Änderungen.
   * @returns Das Beginn-Feld.
   */
  function bearbeiten(onChange: (s: IPerWeekdaySchicht) => void): HTMLInputElement {
    document.body.appendChild(form);
    mount(form, <SchichtSection title="Früh" schicht={schicht} onChange={onChange} />);
    flushExtern(() => form.querySelector<HTMLButtonElement>('.schicht-zeile__knopf')!.click());
    const beginn = form.querySelector<HTMLInputElement>('input[type="time"]')!;
    flushExtern(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(beginn, '08:15');
      beginn.dispatchEvent(new Event('input', { bubbles: true }));
      beginn.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return beginn;
  }

  /**
   * Sucht einen Knopf der Zeile an seiner Beschriftung.
   *
   * @param text - Beschriftung.
   * @returns Der Knopf.
   */
  const knopf = (text: string) =>
    [...form.querySelectorAll('button')].find(button => button.textContent?.trim() === text)!;

  it('übernimmt die Zeit beim Verlassen der Zeile ohne weiteren Klick', () => {
    const onChange = vi.fn();
    const beginn = bearbeiten(onChange);

    flushExtern(() => {
      beginn.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ default: { beginn: '08:15', ende: '15:00', pause: 30 } }),
    );
  });

  it('übernimmt nicht, solange der Fokus in der Zeile bleibt', () => {
    const onChange = vi.fn();
    const beginn = bearbeiten(onChange);

    flushExtern(() => {
      beginn.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: knopf('Fertig') }));
    });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('"Verwerfen" übernimmt nichts', () => {
    const onChange = vi.fn();
    bearbeiten(onChange);

    flushExtern(() => knopf('Verwerfen').click());

    expect(onChange).not.toHaveBeenCalled();
  });
});
