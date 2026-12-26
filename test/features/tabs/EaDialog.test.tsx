import { describe, expect, it } from 'bun:test';
import { dialog, haengeEin, meldung, mocks, tabelle } from './tabHelfer';
import Storage from '@/shared/lib/storage/Storage';
import type { IDatenEA, IDatenEWT } from '@/types';

const { EaTab } = await import('@/features/ea/ui/EaTab');

const ea = (_id: string, Tag: string, EWT?: string): IDatenEA => ({
  _id,
  Tag,
  Dauer: '06:00',
  Taetigkeit: 'Weiche',
  Entgeltgruppe: '103',
  EWT,
});
const ewt = (_id: string, Tag: string, beginE = '07:00', endeE = '15:45') =>
  ({ _id, Tag, Buchungstag: Tag, Schicht: 'T', beginE, endeE }) as IDatenEWT;
const gespeichert = () => Storage.get<IDatenEA[]>('dataEA', true);
const table = () => tabelle<IDatenEA>('tableEA');

async function bearbeite(index = 0) {
  table().options.editing.editRow!(table().rows.array[index]);
  return dialog();
}

describe('EA-Eintrag bearbeiten', () => {
  const daten = {
    dataEA: [ea('a', '05.03.2026'), ea('b', '06.03.2026', 'belegt')],
    dataE: [ewt('frei', '2026-03-09'), ewt('leer', '2026-03-10', '', ''), ewt('belegt', '2026-03-06')],
  };

  it('uebernimmt Tag und Dauer aus dem gewaehlten EWT-Tag', async () => {
    await haengeEin(<EaTab />, daten);
    const d = await bearbeite();

    d.setze('ewtRefSelect', 'frei');

    expect(d.feld('Tag').value).toBe('2026-03-09');
    expect(d.feld('Dauer').value).toBe('08:15'); // 8:45 minus 30 min Pause
    expect(d.feld('Dauer').disabled).toBe(true);

    d.absenden();
    expect(gespeichert().find(z => z._id === 'a')).toMatchObject({ Tag: '09.03.2026', Dauer: '08:15', EWT: 'frei' });
  });

  it('laesst die Dauer frei, wenn der EWT-Tag keine Zeiten hat', async () => {
    await haengeEin(<EaTab />, daten);
    const d = await bearbeite();

    d.setze('ewtRefSelect', 'leer');

    expect(d.feld('Dauer').disabled).toBe(false);
    expect(d.feld('Dauer').value).toBe('06:00');
  });

  it('gibt Tag und Dauer beim Loesen der Zuordnung wieder frei', async () => {
    await haengeEin(<EaTab />, daten);
    const d = await bearbeite();

    d.setze('ewtRefSelect', 'frei');
    d.setze('ewtRefSelect', '');

    expect(d.feld('Tag').disabled).toBe(false);
    expect(d.feld('Dauer').disabled).toBe(false);
  });

  it('sperrt EWT-Tage, die schon an einem anderen Eintrag haengen', async () => {
    await haengeEin(<EaTab />, daten);
    const d = await bearbeite();

    const optionen = [...d.feld<HTMLSelectElement>('ewtRefSelect').options];
    expect(optionen.find(o => o.value === 'belegt')!.disabled).toBe(true);
    expect(optionen.find(o => o.value === 'frei')!.disabled).toBe(false);
  });

  it('nimmt keinen zweiten Eintrag am selben Tag an', async () => {
    await haengeEin(<EaTab />, daten);
    const d = await bearbeite();

    d.setze('Tag', '2026-03-06');
    d.absenden();

    expect(meldung()).toContain('bereits ein Eintrag');
    expect(table().rows.array[0].cells.Tag).toBe('05.03.2026');
  });

  it('legt aus dem leeren Dialog eine neue Zeile an', async () => {
    await haengeEin(<EaTab />);
    table().options.editing.addRow!();
    const d = await dialog();
    mocks.snackBar.mockClear();

    d.setze('Tag', '2026-03-12');
    d.setze('Dauer', '07:00');
    d.setze('Taetigkeit', 'Gleisbau');
    d.setze('Entgeltgruppe', d.feld<HTMLSelectElement>('Entgeltgruppe').options[1].value);
    d.absenden();

    expect(mocks.snackBar).not.toHaveBeenCalled();
    expect(gespeichert()).toHaveLength(1);
    expect(gespeichert()[0]).toMatchObject({ Tag: '12.03.2026', Dauer: '07:00', Taetigkeit: 'Gleisbau' });
  });
});
