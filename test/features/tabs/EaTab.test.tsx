import { describe, expect, it } from 'bun:test';
import { bestaetige, dialogTitel, haengeEin, klick, meldung, mocks, tabelle, warte } from './tabHelfer';
import type { IDatenEA } from '@/types';

const { EaTab } = await import('@/features/ea/ui/EaTab');

const ea = (_id: string, Tag: string): IDatenEA => ({
  _id,
  Tag,
  Dauer: '08:00',
  Taetigkeit: 'x',
  Entgeltgruppe: '103',
});
const zeilen = [ea('a', '05.03.2026'), ea('b', '06.03.2026'), ea('c', '07.04.2026')];
const tags = () =>
  tabelle<IDatenEA>('tableEA')
    .rows.getFilteredRows()
    .map(row => row.cells.Tag);

describe('EaTab', () => {
  it('zeigt nur die Zeilen des gewaehlten Monats', async () => {
    await haengeEin(<EaTab />, { dataEA: zeilen });

    expect(tags()).toEqual(['05.03.2026', '06.03.2026']);
  });

  it('oeffnet die Dialoge zum Hinzufuegen, Bearbeiten und Anzeigen', async () => {
    await haengeEin(<EaTab />, { dataEA: zeilen });
    const table = tabelle<IDatenEA>('tableEA');
    const row = table.rows.array[0];

    klick('btnESEA');
    expect(dialogTitel()).toContain('Entgeltausgleich');
    table.options.editing.editRow?.(row);
    expect(dialogTitel()).toBe('Entgeltausgleich bearbeiten');
    table.options.editing.showRow?.(row);
    expect(dialogTitel()).toBe('Entgeltausgleich anzeigen');
    expect(mocks.showModal).toHaveBeenCalledTimes(3);
  });

  it('reicht Speichern, PDF und Hilfe weiter', async () => {
    await haengeEin(<EaTab />, { dataEA: zeilen });

    klick('btnSaveEA');
    klick('btnDownloadEA');
    klick('btnHelpEA');
    await warte();

    expect(mocks.saveDaten.mock.calls[0][0]).toBe(document.querySelector('#btnSaveEA'));
    expect(mocks.generatePDF).toHaveBeenCalledWith(document.querySelector('#btnDownloadEA'), 'EA');
    expect(mocks.hilfe).toHaveBeenCalledWith('tab.ea');
  });

  it('merkt eine Zeile zum Loeschen vor', async () => {
    await haengeEin(<EaTab />, { dataEA: zeilen });
    const table = tabelle<IDatenEA>('tableEA');

    table.options.editing.deleteRow?.(table.rows.array[0]);

    expect(table.rows.array[0]._state).toBe('deleted');
  });

  it('loescht nach Rueckfrage nur die Zeilen des Monats', async () => {
    await haengeEin(<EaTab />, { dataEA: zeilen });
    const table = tabelle<IDatenEA>('tableEA');

    table.options.editing.deleteAllRows?.();
    bestaetige();

    expect(table.rows.array.map(row => row._state)).toEqual(['deleted', 'deleted', 'unchanged']);
  });

  it('gibt es vor 2025 nicht: keine Zeilen, Meldung statt Dialog und PDF', async () => {
    await haengeEin(<EaTab />, { dataEA: [ea('a', '05.03.2024')] }, { jahr: 2024 });
    const table = tabelle<IDatenEA>('tableEA');

    klick('btnESEA');
    table.options.editing.addRow?.();
    klick('btnDownloadEA');
    await warte();

    expect(tags()).toEqual([]);
    expect(meldung()).toContain('vor 2025');
    expect(mocks.showModal).not.toHaveBeenCalled();
    expect(mocks.generatePDF).not.toHaveBeenCalled();
  });
});
