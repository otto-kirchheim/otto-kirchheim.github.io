import { describe, expect, it } from 'bun:test';
import { bestaetige, dialogTitel, haengeEin, klick, mocks, tabelle, warte } from './tabHelfer';
import type { IDatenEWT } from '@/types';

const { EwtTab } = await import('@/features/ewt/ui/EwtTab');

const ewt = (_id: string, Tag: string, berechnen = true): IDatenEWT => ({
  _id,
  Tag,
  Buchungstag: Tag,
  Einsatzort: '',
  Schicht: 'T',
  abWE: '06:00',
  ab1E: '06:30',
  anEE: '07:00',
  beginE: '07:00',
  endeE: '15:45',
  abEE: '15:45',
  an1E: '16:15',
  anWE: '16:45',
  berechnen,
});
const zeilen = [ewt('a', '2026-03-05'), ewt('b', '2026-03-06', false), ewt('c', '2026-04-07')];
const zeile = (id: string) => tabelle<IDatenEWT>('tableE').rows.array.find(row => row._id === id)!;

describe('EwtTab', () => {
  it('zeigt nur die Zeilen des gewaehlten Monats', async () => {
    await haengeEin(<EwtTab />, { dataE: zeilen });

    expect(
      tabelle<IDatenEWT>('tableE')
        .rows.getFilteredRows()
        .map(row => row._id),
    ).toEqual(['a', 'b']);
  });

  it('oeffnet die Dialoge zum Hinzufuegen, Bearbeiten und Anzeigen', async () => {
    await haengeEin(<EwtTab />, { dataE: zeilen });
    const table = tabelle<IDatenEWT>('tableE');

    klick('btnESEE');
    expect(mocks.showModal).toHaveBeenCalledTimes(1);
    table.options.editing.addRow?.();
    expect(dialogTitel()).toBe('Anwesenheit hinzufügen');
    table.options.editing.editRow?.(table.rows.array[0]);
    expect(dialogTitel()).toBe('Anwesenheit bearbeiten');
    table.options.editing.showRow?.(table.rows.array[0]);
    expect(dialogTitel()).toBe('Anwesenheit anzeigen');
  });

  it('reicht Speichern, PDF und Hilfe weiter', async () => {
    await haengeEin(<EwtTab />, { dataE: zeilen });

    klick('btnSaveE');
    klick('btnDownloadE');
    klick('btnHelpEWT');
    await warte();

    expect(mocks.saveDaten).toHaveBeenCalledTimes(1);
    expect(mocks.generatePDF).toHaveBeenCalledWith(document.querySelector('#btnDownloadE'), 'E');
    expect(mocks.hilfe).toHaveBeenCalledWith('tab.ewt');
  });

  it('"Alle Zeiten entfernen" leert nur berechnete Zeilen des Monats', async () => {
    await haengeEin(<EwtTab />, { dataE: zeilen });

    tabelle<IDatenEWT>('tableE').options.editing.customButton![0].function!();
    bestaetige();

    expect(zeile('a').cells.beginE).toBe('');
    expect(zeile('a').cells.anWE).toBe('');
    expect(zeile('b').cells.beginE).toBe('07:00');
    expect(zeile('c').cells.beginE).toBe('07:00');
  });

  it('uebernimmt den Schalter "Berechnen" in die Zeile', async () => {
    const container = await haengeEin(<EwtTab />, { dataE: zeilen });

    container.querySelector<HTMLInputElement>('#tableE tbody input.row-checkbox')!.click();

    expect(zeile('a').cells.berechnen).toBe(false);
    expect(zeile('a')._state).toBe('modified');
  });

  it('loescht einzelne Zeilen und nach Rueckfrage die des Monats', async () => {
    await haengeEin(<EwtTab />, { dataE: zeilen });
    const table = tabelle<IDatenEWT>('tableE');

    table.options.editing.deleteRow?.(zeile('a'));
    table.options.editing.deleteAllRows?.();
    bestaetige();

    expect([zeile('a')._state, zeile('b')._state, zeile('c')._state]).toEqual(['deleted', 'deleted', 'unchanged']);
  });
});
