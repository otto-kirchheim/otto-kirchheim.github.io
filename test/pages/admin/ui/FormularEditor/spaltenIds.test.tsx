import { beforeAll, describe, expect, it, mock } from 'bun:test';
import '@/app/features';
import { ladeAdminFeatures } from '@/pages/admin/adminFeatures';
import type { Konfig } from '@/pages/admin/ui/FormularEditor/FormularEditor';
import { feldMitBeschriftung } from '@test/reactRender';
import type { TabellenDef } from '@otto-kirchheim/nebengeld-shared';
import { klick, knoepfe, waehle, zeige } from './editorHelfer';

// Die Zeichenfläche braucht ein echtes PDF; hier zählen nur die gemeldeten Konfigurationen.
mock.module('@/pages/admin/ui/FormularEditor/PdfCanvas', () => ({ PdfCanvas: () => null }));

const { FormularEditor } = await import('@/pages/admin/ui/FormularEditor/FormularEditor');

beforeAll(async () => {
  await ladeAdminFeatures();
});

const tag = { key: 'tagBE', label: 'Tag', x: 10, size: 8 };
const zeit = { key: 'beginBE', label: 'Beginn', x: 40, size: 8 };

/** Alte Vorlage ohne IDs: eine Tabelle mit Summe unter „Tag“. */
function rendere(seitenSpalten?: (typeof tag)[]) {
  const start = {
    seiten: [
      { quelle: 0, felder: {}, bereiche: [{ tabelle: 'haupt', ...(seitenSpalten && { spalten: seitenSpalten }) }] },
    ],
    tabellen: {
      haupt: {
        quelle: 'Daten.BE',
        startY: 700,
        maxZeilen: 5,
        hoehe: 14,
        spalten: [tag],
        sonderzeilen: { S: { zellen: [{ spaltenIndex: 0, art: 'summe' }] } },
      },
    },
  } as Konfig;
  const gerendert = zeige(start, (wert, setze) => (
    <FormularEditor formular="bereitschaft" datei={new File([], 'v.pdf')} value={wert} onChange={setze} />
  ));
  const haupt = (): TabellenDef => gerendert.stand.wert.tabellen.haupt!;
  const seite = () => gerendert.stand.wert.seiten[0]!.bereiche[0]!.spalten;
  const knopf = (text: string, nr = 0) => klick(knoepfe(gerendert.container, text)[nr]!);
  return { ...gerendert, haupt, seite, knopf };
}

describe('FormularEditor: feste Spalten-IDs', () => {
  it('meldet schon die erste Änderung mit IDs, neue Zellen inklusive; Umbau behält sie', () => {
    const { container, haupt, knopf } = rendere();

    knopf('+ Spalte');
    const [alt, neu] = haupt().spalten;
    expect(alt!.id).toBeTruthy();
    expect(neu!.id).toBeTruthy();
    expect(neu!.id).not.toBe(alt!.id);
    expect(haupt().sonderzeilen!.S!.zellen[0]!.spaltenId).toBe(alt!.id);

    const bezeichnung = neu!.label ?? neu!.key;
    waehle(feldMitBeschriftung(container, `Art der Zelle: ${bezeichnung}`) as unknown as HTMLSelectElement, 'summe');
    expect(haupt().sonderzeilen!.S!.zellen[1]).toMatchObject({ spaltenIndex: 1, spaltenId: neu!.id });

    knopf('Berechnet');
    expect(haupt().spalten[0]!.id).toBe(alt!.id);

    knopf('Nach unten');
    expect(haupt().spalten.map(s => s.id)).toEqual([neu!.id, alt!.id]);
    expect(haupt().sonderzeilen!.S!.zellen[0]).toMatchObject({ spaltenIndex: 1, spaltenId: alt!.id });
  });

  it('Seite mit eigenen Spalten: fehlende Tabellenspalte lässt sich mit derselben ID übernehmen', () => {
    const { container, haupt, seite, knopf } = rendere([zeit]);
    const auswahl = () =>
      feldMitBeschriftung(container, 'Spalte aus der Tabelle übernehmen') as unknown as HTMLSelectElement | null;

    // Alte Vorlage: „Beginn“ stand an Position 0 und trägt deshalb die ID von „Tag“.
    expect(auswahl()).toBeNull();

    knopf('Spalte löschen');
    const id = haupt().spalten[0]!.id ?? '';
    waehle(auswahl()!, id);
    expect(seite()!.map(s => [s.label, s.id])).toEqual([['Tag', id]]);
    expect(haupt().spalten[0]!.id).toBe(id);
    expect(auswahl()).toBeNull();
  });
});
