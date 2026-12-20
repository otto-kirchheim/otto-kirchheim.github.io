import { afterEach, describe, expect, it, vi } from 'bun:test';

const { fetchVorgabenYearsMock } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  fetchVorgabenYearsMock: vi.fn(),
}));

vi.mock('@/pages/admin/api/api', () => ({
  fetchVorgabenYears: fetchVorgabenYearsMock,
  fetchVorgabeByYear: vi.fn(),
  upsertVorgabeByYear: vi.fn(),
  deleteVorgabeByYear: vi.fn(),
}));

import { flushExtern, mount, unmount } from '@/shared/lib/react-root/reactRoot';
import { AdminVorgabenEditor } from '@/pages/admin/ui/AdminVorgabenEditor';

describe('AdminVorgabenEditor: Jahr anlegen', () => {
  const container = document.createElement('div');
  const originalPrompt = window.prompt;

  afterEach(() => {
    window.prompt = originalPrompt;
    unmount(container);
    container.remove();
  });

  it('uebernimmt den letzten Stand des Vorjahres in den Januar', async () => {
    fetchVorgabenYearsMock.mockResolvedValue([
      {
        _id: 2026,
        Vorgaben: [
          { key: 7, value: { Tarifkraft: 16 } },
          { key: 1, value: { Tarifkraft: 14, TE8: 6 } },
        ],
      },
    ]);
    window.prompt = () => '2027';
    document.body.appendChild(container);
    mount(container, <AdminVorgabenEditor />);
    await new Promise(resolve => setTimeout(resolve, 10));

    const anlegen = [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Jahr anlegen')!;
    flushExtern(() => anlegen.click());
    await new Promise(resolve => setTimeout(resolve, 10));

    const werte = [...container.querySelectorAll<HTMLInputElement>('input[type="number"]')].map(input => input.value);
    expect(container.querySelector('select')!.value).toBe('2027');
    // Ein Monatseintrag (Januar) mit dem Stand zum Jahresende: Juli ueberschreibt Tarifkraft, TE8 bleibt.
    expect(werte.filter(wert => wert !== '')).toEqual(['1', '16', '6']);
  });
});
