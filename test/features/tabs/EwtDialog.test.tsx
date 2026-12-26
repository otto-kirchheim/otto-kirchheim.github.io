import { describe, expect, it } from 'bun:test';
import { dialog, haengeEin, klick, meldung, mocks, tabelle } from './tabHelfer';
import Storage from '@/shared/lib/storage/Storage';
import type { IDatenEWT } from '@/types';

const { EwtTab } = await import('@/features/ewt/ui/EwtTab');

const table = () => tabelle<IDatenEWT>('tableE');
const gespeichert = () => Storage.get<IDatenEWT[]>('dataE', true);

async function neu(daten: IDatenEWT[] = []) {
  await haengeEin(<EwtTab />, { dataE: daten });
  klick('btnESEE');
  return dialog();
}

describe('neue Anwesenheit', () => {
  it('berechnet die Zeiten aus der Schicht und speichert die Zeile', async () => {
    const d = await neu();

    d.setze('Tag', '2026-03-10');
    d.setze('Schicht', 'T');
    d.absenden();

    expect(gespeichert()).toHaveLength(1);
    expect(gespeichert()[0]).toMatchObject({ Tag: '2026-03-10', Buchungstag: '2026-03-10', Schicht: 'T' });
    expect(gespeichert()[0].beginE).toMatch(/^\d\d:\d\d$/);
    expect(gespeichert()[0].endeE).toMatch(/^\d\d:\d\d$/);
  });

  it('"Buero" nimmt die Erste Taetigkeitsstaette ohne Fahrt', async () => {
    const d = await neu();

    d.setze('Tag', '2026-03-10');
    d.feld('berechnen2').click();
    d.absenden();

    expect(gespeichert()[0]).toMatchObject({ berechnen: false, ab1E: '', anEE: '', abEE: '', an1E: '' });
  });

  it('nimmt keinen identischen Eintrag zweimal an', async () => {
    const d = await neu();

    d.setze('Tag', '2026-03-10');
    d.setze('Schicht', 'T');
    d.absenden();
    d.setze('Tag', '2026-03-10');
    d.setze('Schicht', 'T');
    d.absenden();

    expect(meldung()).toContain('identischer Eintrag');
    expect(gespeichert()).toHaveLength(1);
  });

  it('belebt eine zum Loeschen vorgemerkte Zeile desselben Tages wieder', async () => {
    const d = await neu();
    d.setze('Tag', '2026-03-10');
    d.setze('Schicht', 'T');
    d.absenden();
    const row = table().rows.array[0];
    row._id = 'x';
    row._state = 'unchanged';
    row.deleteRow();

    d.setze('Tag', '2026-03-10');
    d.setze('Schicht', 'N');
    d.absenden();

    expect(table().rows.array).toHaveLength(1);
    expect(table().rows.array[0]._state).not.toBe('deleted');
    expect(table().rows.array[0].cells.Schicht).toBe('N');
  });

  it('zeigt den Buchungstag nur, wenn er vom Tag abweicht', async () => {
    const d = await neu();

    d.setze('Tag', '2026-03-10');
    d.setze('Schicht', 'T');

    expect(d.feld<HTMLDivElement>('buchungstagHinweis').hidden).toBe(true);
  });
});

describe('Anwesenheit anzeigen', () => {
  it('uebernimmt den Schalter "Berechnen?" sofort in Zeile und Storage', async () => {
    const zeile = { _id: 'a', Tag: '2026-03-10', Buchungstag: '2026-03-10', Einsatzort: '', Schicht: 'T' };
    await haengeEin(<EwtTab />, { dataE: [{ ...zeile, beginE: '07:00', endeE: '15:45', berechnen: true }] });

    table().options.editing.showRow!(table().rows.array[0]);
    const anzeige = mocks.showModal.mock.results.at(-1)!.value as HTMLElement;
    await new Promise(resolve => setTimeout(resolve, 0));
    anzeige.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();

    expect(table().rows.array[0].cells.berechnen).toBe(false);
    expect(gespeichert()[0].berechnen).toBe(false);
  });
});
