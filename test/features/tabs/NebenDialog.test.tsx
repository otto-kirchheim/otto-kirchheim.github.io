import { describe, expect, it } from 'bun:test';
import { dialog, haengeEin, meldung, tabelle } from './tabHelfer';
import Storage from '@/shared/lib/storage/Storage';
import { ZULAGEN_CATALOG, ZulageCategory } from '@/shared/lib/zulagen/zulagenCatalog';
import { VorgabenUMock } from '@test/mockData';
import type { IDatenEWT, IDatenN } from '@/types';

const { NebenTab } = await import('@/features/ez/ui/NebenTab');

const n = (_id: string, Tag: string, EWT?: string): IDatenN => ({
  _id,
  Tag,
  Beginn: '06:00',
  Ende: '14:00',
  Auftragsnummer: '123456789',
  Zulagen: [{ Typ: '040', Wert: 1 }],
  EWT,
});
const ewt = (_id: string, Tag: string) =>
  ({ _id, Tag, Buchungstag: Tag, Schicht: 'T', beginE: '07:00', endeE: '15:45' }) as IDatenEWT;
const daten = {
  dataN: [n('a', '05.03.2026'), n('b', '06.03.2026', 'belegt')],
  dataE: [ewt('frei', '2026-03-09'), ewt('belegt', '2026-03-06')],
};
const table = () => tabelle<IDatenN>('tableN');
const gespeichert = () => Storage.get<IDatenN[]>('dataN', true);

async function bearbeite() {
  table().options.editing.editRow!(table().rows.array[0]);
  return dialog();
}

describe('Nebenbezug bearbeiten', () => {
  it('uebernimmt Tag, Beginn und Ende aus dem gewaehlten EWT-Tag', async () => {
    await haengeEin(<NebenTab />, daten);
    const d = await bearbeite();

    d.setze('ewtRefSelect', 'frei');
    expect(d.feld('Tag').disabled).toBe(true);
    d.absenden();

    expect(gespeichert().find(z => z._id === 'a')).toMatchObject({
      Tag: '09.03.2026',
      Beginn: '07:00',
      Ende: '15:45',
      EWT: 'frei',
    });
  });

  it('gibt den Tag beim Loesen der Zuordnung wieder frei', async () => {
    await haengeEin(<NebenTab />, daten);
    const d = await bearbeite();

    d.setze('ewtRefSelect', 'frei');
    d.setze('ewtRefSelect', '');

    expect(d.feld('Tag').disabled).toBe(false);
  });

  it('speichert geaenderte Zulagen samt Anzeigetext', async () => {
    await haengeEin(<NebenTab />, daten);
    const d = await bearbeite();

    d.setze('zulage-040', '1');
    d.absenden();

    const zeile = gespeichert().find(z => z._id === 'a')!;
    expect(zeile.Zulagen).toEqual([{ Typ: '040', Wert: 1 }]);
    expect(zeile.zulagenAnzeigeN).toContain('040');
  });

  it('speichert keinen Eintrag ohne Zulage (lehnt der Server ab)', async () => {
    await haengeEin(<NebenTab />, daten);
    const d = await bearbeite();

    d.setze('zulage-040', '0');
    d.absenden();

    expect(meldung()).toContain('Mindestens eine Zulage');
    expect(table().rows.array[0].cells.Zulagen).toEqual([{ Typ: '040', Wert: 1 }]);
  });

  it('nimmt keinen zweiten Eintrag am selben Tag an', async () => {
    await haengeEin(<NebenTab />, daten);
    const d = await bearbeite();

    d.setze('Tag', '2026-03-06');
    d.absenden();

    expect(meldung()).toContain('bereits ein Eintrag');
    expect(table().rows.array[0].cells.Tag).toBe('05.03.2026');
  });

  it('legt aus dem leeren Dialog eine neue Zeile an', async () => {
    await haengeEin(<NebenTab />);
    Storage.set('VorgabenU', {
      ...VorgabenUMock,
      Einstellungen: { ...VorgabenUMock.Einstellungen, benoetigteZulagen: ['040'] },
    });
    table().options.editing.addRow!();
    const d = await dialog();

    d.setze('Tag', '2026-03-12');
    d.setze('Auftragsnummer', '987654321');
    d.setze('Beginn', '08:00');
    d.setze('Ende', '12:00');
    d.setze('zulage-040', '1');
    d.absenden();

    expect(gespeichert()).toHaveLength(1);
    expect(gespeichert()[0]).toMatchObject({ Tag: '12.03.2026', Beginn: '08:00', Auftragsnummer: '987654321' });
  });
});

describe('Nebenbezug, Grenze je Monat', () => {
  // Sieben andere Erschwerniszulagen an einem Tag des Monats; die 8. waere "824".
  const benutzt = ZULAGEN_CATALOG.filter(
    item => item.category === ZulageCategory.Erschwerniszulage && item.code !== '824',
  )
    .slice(0, 7)
    .map(item => ({ Typ: item.code, Wert: 60 }));
  const voll = {
    dataN: [
      { ...n('voll', '02.03.2026'), Zulagen: benutzt },
      { ...n('a', '05.03.2026'), Zulagen: [] },
    ],
  };

  it('speichert beim Bearbeiten keine 8. Erschwerniszulage', async () => {
    await haengeEin(<NebenTab />, voll);
    Storage.set('VorgabenU', {
      ...VorgabenUMock,
      Einstellungen: { ...VorgabenUMock.Einstellungen, benoetigteZulagen: ['824'] },
    });
    table().options.editing.editRow!(table().rows.array[1]);
    const d = await dialog();
    d.setze('zulage-824', '60');
    d.absenden();

    expect(meldung()).toContain('höchstens 7');
    expect(table().rows.array[1].cells.Zulagen).toEqual([]);
  });
});
