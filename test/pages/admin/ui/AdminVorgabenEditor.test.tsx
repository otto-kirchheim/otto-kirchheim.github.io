import { afterEach, describe, expect, it, vi } from 'bun:test';

const { fetchVorgabenYearsMock, upsertMock } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(
  () => ({
    fetchVorgabenYearsMock: vi.fn(),
    upsertMock: vi.fn(),
  }),
);

vi.mock('@/pages/admin/api/api', () => ({
  fetchVorgabenYears: fetchVorgabenYearsMock,
  fetchVorgabeByYear: vi.fn(),
  upsertVorgabeByYear: upsertMock,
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
    expect(werte.filter(wert => wert !== '')).toEqual(['16', '6']);
  });
});

describe('AdminVorgabenEditor: Monate', () => {
  const container = document.createElement('div');

  afterEach(() => {
    unmount(container);
    container.remove();
    upsertMock.mockReset();
  });

  /** Mountet den Editor mit den Monaten eines Jahres. */
  async function oeffne(monate: number[]): Promise<void> {
    fetchVorgabenYearsMock.mockResolvedValue([
      { _id: 2026, Vorgaben: monate.map(key => ({ key, value: { Tarifkraft: 14 } })) },
    ]);
    document.body.appendChild(container);
    mount(container, <AdminVorgabenEditor />);
    await new Promise(resolve => setTimeout(resolve, 10));
  }

  const monatsAuswahlen = () => [...container.querySelectorAll('select')].slice(1);
  const knopf = (text: string) => [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!;

  it('bietet je Eintrag nur freie Monate an und haengt einen freien an', async () => {
    await oeffne([1, 12]);

    flushExtern(() => knopf('Monat hinzuf\u00fcgen').click());

    const [januar, dezember, neu] = monatsAuswahlen();
    expect([januar.value, dezember.value, neu.value]).toEqual(['1', '12', '2']);
    expect(januar.disabled).toBe(true);
    expect([...neu.options].map(option => option.value)).toEqual(['2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
  });

  it('speichert keine doppelten Monate', async () => {
    await oeffne([1, 1]);

    flushExtern(() => knopf('Speichern').click());

    expect(upsertMock).not.toHaveBeenCalled();
  });
});
