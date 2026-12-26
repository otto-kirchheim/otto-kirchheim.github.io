import { describe, expect, it } from 'bun:test';
import { LreType } from '@otto-kirchheim/nebengeld-shared';
import { bestaetige, dialogTitel, haengeEin, klick, meldung, mocks, tabelle, warte } from './tabHelfer';
import type { IDatenBE, IDatenBZ } from '@/types';

const { BereitschaftTab } = await import('@/features/ber/ui/BereitschaftTab');

const bz = (_id: string, von: string, bis: string): IDatenBZ => ({ _id, Beginn: von, Ende: bis, Pause: 0 });
const be = (_id: string, Tag: string): IDatenBE => ({
  _id,
  Tag,
  Auftragsnummer: '123456789',
  Beginn: '18:00',
  Ende: '19:00',
  LRE: LreType.LRE_1,
  PrivatKm: 0,
});
/** `mit` enthaelt den Einsatz, `ohne` keinen. */
const zeitraeume = [
  bz('mit', '2026-03-02T16:00', '2026-03-03T06:00'),
  bz('ohne', '2026-03-10T16:00', '2026-03-11T06:00'),
  bz('april', '2026-04-10T16:00', '2026-04-11T06:00'),
];
const daten = { dataBZ: zeitraeume, dataBE: [be('e', '02.03.2026'), be('f', '02.04.2026')] };
const zeitraum = (id: string) => tabelle<IDatenBZ>('tableBZ').rows.array.find(row => row._id === id)!;

describe('BereitschaftTab', () => {
  it('zeigt Zeitraeume und Einsaetze des gewaehlten Monats', async () => {
    await haengeEin(<BereitschaftTab />, daten);

    expect(
      tabelle<IDatenBZ>('tableBZ')
        .rows.getFilteredRows()
        .map(row => row._id),
    ).toEqual(['mit', 'ohne']);
    expect(
      tabelle<IDatenBE>('tableBE')
        .rows.getFilteredRows()
        .map(row => row._id),
    ).toEqual(['e']);
  });

  it('loescht keinen Zeitraum, in dem ein Einsatz liegt', async () => {
    await haengeEin(<BereitschaftTab />, daten);
    const { editing } = tabelle<IDatenBZ>('tableBZ').options;

    editing.deleteRow?.(zeitraum('mit'));
    expect(zeitraum('mit')._state).toBe('unchanged');
    expect(meldung()).toContain('kann nicht gelöscht werden');

    editing.deleteRow?.(zeitraum('ohne'));
    expect(zeitraum('ohne')._state).toBe('deleted');
  });

  it('loescht nicht alle Zeitraeume, solange Einsaetze daran haengen', async () => {
    await haengeEin(<BereitschaftTab />, daten);

    tabelle<IDatenBZ>('tableBZ').options.editing.deleteAllRows?.();

    expect(meldung()).toContain('Zuordnung zu Zeiträumen');
    expect(zeitraum('ohne')._state).toBe('unchanged');
  });

  it('loescht ohne Einsaetze nach Rueckfrage die Zeitraeume des Monats', async () => {
    await haengeEin(<BereitschaftTab />, { dataBZ: zeitraeume });

    tabelle<IDatenBZ>('tableBZ').options.editing.deleteAllRows?.();
    bestaetige();

    expect(['mit', 'ohne', 'april'].map(id => zeitraum(id)._state)).toEqual(['deleted', 'deleted', 'unchanged']);
  });

  it('loescht Einsaetze einzeln und je Monat', async () => {
    await haengeEin(<BereitschaftTab />, { ...daten, dataBE: [...daten.dataBE, be('g', '12.03.2026')] });
    const table = tabelle<IDatenBE>('tableBE');
    const einsatz = (id: string) => table.rows.array.find(row => row._id === id)!;

    table.options.editing.deleteRow?.(einsatz('e'));
    table.options.editing.deleteAllRows?.();
    bestaetige();

    expect(['e', 'f', 'g'].map(id => einsatz(id)._state)).toEqual(['deleted', 'unchanged', 'deleted']);
  });

  it('oeffnet die Dialoge beider Tabellen', async () => {
    await haengeEin(<BereitschaftTab />, daten);
    const bzTable = tabelle<IDatenBZ>('tableBZ');
    const beTable = tabelle<IDatenBE>('tableBE');

    klick('btnESZ');
    klick('btnESE');
    expect(mocks.showModal).toHaveBeenCalledTimes(2);

    bzTable.options.editing.addRow?.();
    expect(dialogTitel()).toBe('Zeitraum hinzufügen');
    bzTable.options.editing.editRow?.(zeitraum('mit'));
    expect(dialogTitel()).toBe('Zeitraum bearbeiten');
    bzTable.options.editing.showRow?.(zeitraum('mit'));
    expect(dialogTitel()).toBe('Zeitraum anzeigen');
    beTable.options.editing.addRow?.();
    expect(dialogTitel()).toBe('Einsatz hinzufügen');
    beTable.options.editing.editRow?.(beTable.rows.array[0]);
    expect(dialogTitel()).toBe('Einsatz bearbeiten');
    beTable.options.editing.showRow?.(beTable.rows.array[0]);
    expect(dialogTitel()).toBe('Einsatz anzeigen');
  });

  it('reicht Speichern, PDF und Hilfe weiter', async () => {
    await haengeEin(<BereitschaftTab />, daten);

    klick('btnSaveB');
    klick('btnDownloadB');
    klick('btnHelpBereitschaft');
    await warte();

    expect(mocks.saveDaten).toHaveBeenCalledTimes(1);
    expect(mocks.generatePDF).toHaveBeenCalledWith(document.querySelector('#btnDownloadB'), 'B');
    expect(mocks.hilfe).toHaveBeenCalledWith('tab.bereitschaft');
  });
});
