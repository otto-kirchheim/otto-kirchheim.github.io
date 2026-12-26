import { describe, expect, it } from 'bun:test';
import { bestaetige, dialogTitel, haengeEin, klick, meldung, mocks, tabelle, warte } from './tabHelfer';
import type { IDatenN } from '@/types';

const { NebenTab } = await import('@/features/ez/ui/NebenTab');

const n = (_id: string, Tag: string): IDatenN => ({
  _id,
  Tag,
  Beginn: '07:00',
  Ende: '15:45',
  Auftragsnummer: '123456789',
});
const zeilen = [n('a', '05.03.2026'), n('b', '07.04.2026')];
const ewt = { _id: 'e', Tag: '2026-03-09', Buchungstag: '2026-03-09', Schicht: 'T', beginE: '07:00', endeE: '15:45' };

describe('NebenTab', () => {
  it('zeigt nur die Zeilen des gewaehlten Monats, die Auftragsnummer in Dreiergruppen', async () => {
    const container = await haengeEin(<NebenTab />, { dataN: zeilen });

    expect(tabelle<IDatenN>('tableN').rows.getFilteredRows()).toHaveLength(1);
    expect(container.querySelector('#tableN tbody')!.textContent).toContain('123 456 789');
  });

  it('oeffnet die Dialoge zum Hinzufuegen, Bearbeiten und Anzeigen', async () => {
    await haengeEin(<NebenTab />, { dataN: zeilen, dataE: [ewt] });
    const table = tabelle<IDatenN>('tableN');
    const row = table.rows.array[0];

    klick('btnESN');
    expect(dialogTitel()).toBe('Neuen Nebenbezug eingeben');
    table.options.editing.addRow?.();
    expect(dialogTitel()).toBe('Nebenbezug hinzufügen');
    table.options.editing.editRow?.(row);
    expect(dialogTitel()).toBe('Nebenbezug bearbeiten');
    table.options.editing.showRow?.(row);
    expect(dialogTitel()).toBe('Nebenbezug anzeigen');
  });

  it('reicht Speichern, PDF und Hilfe weiter', async () => {
    await haengeEin(<NebenTab />, { dataN: zeilen });

    klick('btnSaveN');
    klick('btnDownloadN');
    klick('btnHelpNeben');
    await warte();

    expect(mocks.saveDaten).toHaveBeenCalledTimes(1);
    expect(mocks.generatePDF).toHaveBeenCalledWith(document.querySelector('#btnDownloadN'), 'N');
    expect(mocks.hilfe).toHaveBeenCalledWith('tab.neben');
  });

  it('loescht einzelne Zeilen und nach Rueckfrage die des Monats', async () => {
    await haengeEin(<NebenTab />, { dataN: [...zeilen, n('c', '08.03.2026')] });
    const table = tabelle<IDatenN>('tableN');
    const zustand = (id: string) => table.rows.array.find(row => row._id === id)!._state;

    table.options.editing.deleteRow?.(table.rows.array.find(row => row._id === 'a')!);
    expect([zustand('a'), zustand('b'), zustand('c')]).toEqual(['deleted', 'unchanged', 'unchanged']);

    table.options.editing.deleteAllRows?.();
    bestaetige();
    expect([zustand('a'), zustand('b'), zustand('c')]).toEqual(['deleted', 'unchanged', 'deleted']);
  });

  it('gibt es vor 2024 nicht: Meldung statt Dialog und PDF', async () => {
    await haengeEin(<NebenTab />, {}, { jahr: 2023 });

    klick('btnESN');
    klick('btnDownloadN');
    await warte();

    expect(meldung()).toContain('2023');
    expect(mocks.showModal).not.toHaveBeenCalled();
    expect(mocks.generatePDF).not.toHaveBeenCalled();
  });
});
