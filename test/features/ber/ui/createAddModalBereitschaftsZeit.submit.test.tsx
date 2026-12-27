import { beforeEach, describe, expect, it, vi } from 'bun:test';

const { submitMock } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  submitMock: vi.fn(),
}));

vi.mock('@/features/ber/model/submitBereitschaftsZeiten', () => ({ default: submitMock }));
vi.mock('@/shared/lib/ressource/persistTableData', () => ({ default: vi.fn() }));

import { createAddModalBereitschaftsZeit } from '@/features/ber/ui';
import Storage from '@/shared/lib/storage/Storage';
import { VorgabenUMock } from '@test/mockData';

describe('createAddModalBereitschaftsZeit: Absenden', () => {
  beforeEach(() => {
    Storage.clear();
    Storage.set('VorgabenU', VorgabenUMock);
    Storage.set('Monat', 4);
    Storage.set('Jahr', 2023);
    document.body.innerHTML = '<div class="modal" id="modal" tabindex="-1"></div><table id="tableBZ"></table>';
    vi.clearAllMocks();
  });

  it('ignoriert einen zweiten Submit, solange der erste laeuft', async () => {
    let fertig: () => void = () => {};
    submitMock.mockImplementation(() => new Promise<void>(resolve => (fertig = resolve)));
    createAddModalBereitschaftsZeit();
    const form = document.querySelector<HTMLFormElement>('form')!;
    form.noValidate = true;
    form.checkValidity = () => true;
    const knopf = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const absenden = () =>
      form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: knopf }));

    absenden();
    absenden();

    expect(submitMock).toHaveBeenCalledTimes(1);
    expect(knopf.disabled).toBe(true);

    fertig();
    // Die Sperre von MyFormModal haelt mindestens 400 ms.
    await new Promise(resolve => setTimeout(resolve, 450));
    expect(knopf.disabled).toBe(false);

    // Der Dialog ist nach Erfolg zu; die Sperre darf einen neu geoeffneten nicht blockieren.
    document.body.innerHTML = '<div class="modal" id="modal" tabindex="-1"></div><table id="tableBZ"></table>';
    createAddModalBereitschaftsZeit();
    const neuesForm = document.querySelector<HTMLFormElement>('form')!;
    neuesForm.checkValidity = () => true;
    neuesForm.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    expect(submitMock).toHaveBeenCalledTimes(2);
    fertig();
    await new Promise(resolve => setTimeout(resolve, 0));
  });
});
