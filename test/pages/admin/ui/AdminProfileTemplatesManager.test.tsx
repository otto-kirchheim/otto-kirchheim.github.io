import { beforeEach, describe, expect, it, vi } from 'bun:test';
import { render, setzeWert } from '@test/reactRender';

const { fetchMock, updateMock } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  fetchMock: vi.fn(),
  updateMock: vi.fn(),
}));

vi.mock('@/pages/admin/api/api', () => ({
  fetchProfileTemplates: fetchMock,
  updateProfileTemplate: updateMock,
  createProfileTemplate: vi.fn(),
  deleteProfileTemplate: vi.fn(),
}));

import { flushExtern } from '@/shared/lib/react-root/reactRoot';
import { AdminProfileTemplatesManager } from '@/pages/admin/ui/AdminProfileTemplatesManager';

async function flush(times = 3): Promise<void> {
  for (let i = 0; i < times; i++) await new Promise(resolve => setTimeout(resolve, 0));
}

const knopf = (wurzel: ParentNode, text: string) =>
  [...wurzel.querySelectorAll('button')].find(button => button.textContent?.trim() === text)!;

describe('AdminProfileTemplatesManager: offene Zeitvariante', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockResolvedValue([
      {
        _id: 't1',
        code: 't1',
        name: 'Vorlage',
        active: true,
        template: {
          Arbeitszeit: { frueh: { aktiv: true, default: { beginn: '07:00', ende: '15:00', pause: 30 } } },
        },
      },
    ]);
    updateMock.mockResolvedValue({});
  });

  it('"Speichern" nimmt die noch offene Variante mit', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    render(<AdminProfileTemplatesManager />, container);
    await flush();

    flushExtern(() => container.querySelector<HTMLButtonElement>('.vorlagen-karte__kopf')!.click());
    const schalter = [...container.querySelectorAll('label')].find(
      label => label.textContent?.trim() === 'Arbeitszeit',
    )!;
    flushExtern(() => schalter.querySelector('input')!.click());
    // Erst eine Aenderung an den Stammdaten gibt "Speichern" frei.
    setzeWert(
      [...container.querySelectorAll('input')].find(input => input.value === 'Vorlage')!,
      'Vorlage neu',
    );
    await flush();

    flushExtern(() => knopf(container, 'Zeitvariante').click());
    const variante = [...container.querySelectorAll('.gruppe')].find(gruppe =>
      gruppe.querySelector(':scope > .gruppe__titel')?.textContent?.includes('Neue Zeitvariante'),
    )!;
    flushExtern(() => knopf(variante, 'Fr').click());
    setzeWert(variante.querySelector<HTMLInputElement>('input[type="time"]')!, '04:10');
    await flush();

    knopf(container, 'Speichern').click();
    await flush();

    expect(updateMock.mock.calls[0][1].template.Arbeitszeit.frueh.overrides).toEqual({ 5: { beginn: '04:10' } });
    container.remove();
  });
});
