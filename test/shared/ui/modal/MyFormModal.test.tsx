import { describe, expect, it, vi } from 'bun:test';
import { createRef } from 'react';
import { render } from '@test/reactRender';

import MyFormModal from '@/shared/ui/modal/MyFormModal';

function renderForm(onSubmit: () => void): HTMLFormElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const ref = createRef<HTMLFormElement>();
  render(
    <MyFormModal myRef={ref} title="Titel" onSubmit={onSubmit}>
      <input name="x" />
    </MyFormModal>,
    container,
  );
  return container.querySelector('form') as HTMLFormElement;
}

const absenden = (form: HTMLFormElement) =>
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

describe('MyFormModal – Doppelklick-Schutz', () => {
  it('führt ein zweites Absenden kurz nach dem ersten nicht aus (Doppelklick)', () => {
    const onSubmit = vi.fn();
    const form = renderForm(onSubmit);

    absenden(form);
    absenden(form);

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('lässt ein späteres Absenden wieder zu (Modal bleibt offen, nächster Eintrag)', async () => {
    const onSubmit = vi.fn();
    const form = renderForm(onSubmit);

    absenden(form);
    await new Promise(resolve => setTimeout(resolve, 450));
    absenden(form);

    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('verhindert beim unterdrückten Absenden das Standardverhalten des Formulars (kein Seiten-Reload)', () => {
    const form = renderForm(vi.fn());
    absenden(form);

    const zweites = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(zweites);

    expect(zweites.defaultPrevented).toBe(true);
  });
});

describe('MyFormModal – Sperre sichtbar', () => {
  const warte = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  const submitKnopf = (form: HTMLFormElement) => form.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  it('deaktiviert den Submit-Knopf nach dem Absenden und gibt ihn mit Fokus wieder frei', async () => {
    const form = renderForm(vi.fn());
    const knopf = submitKnopf(form);
    knopf.focus();

    absenden(form);
    expect(knopf.disabled).toBe(true);

    await warte(450);
    expect(knopf.disabled).toBe(false);
    expect(document.activeElement).toBe(knopf);
  });

  it('bleibt gesperrt, solange das Anlegen laeuft', async () => {
    let fertig: () => void = () => {};
    const onSubmit = vi.fn(() => new Promise<void>(resolve => (fertig = resolve)));
    const form = renderForm(onSubmit);

    absenden(form);
    await warte(450);
    absenden(form);
    expect(submitKnopf(form).disabled).toBe(true);
    expect(onSubmit).toHaveBeenCalledTimes(1);

    fertig();
    await warte(0);
    expect(submitKnopf(form).disabled).toBe(false);
  });

  it('laesst einen Knopf in Ruhe, den React selbst sperrt (Login)', async () => {
    const form = renderForm(vi.fn());
    const knopf = submitKnopf(form);
    knopf.setAttribute('data-react-loading', 'true');

    absenden(form);
    expect(knopf.disabled).toBe(false);
    knopf.disabled = true; // Ladezustand aus dem Store
    await warte(450);

    expect(knopf.disabled).toBe(true);
  });
});
