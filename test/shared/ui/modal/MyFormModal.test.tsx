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
    await new Promise(resolve => setTimeout(resolve, 700));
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
