import { beforeAll, describe, expect, it, mock } from 'bun:test';
import '@/app/features';
import { ladeAdminFeatures } from '@/pages/admin/adminFeatures';
import { feldMitBeschriftung, setzeWert } from '@test/reactRender';
import { flushSync } from 'react-dom';

import type { SeitenDef, TabellenDef } from '@otto-kirchheim/nebengeld-shared';
import { AnkreuzBedingung } from '@/pages/admin/ui/FormularEditor/bedingungEditor';
import { katalogZeilenFelder } from '@/pages/admin/ui/FormularEditor/datenKatalog';
import { FeldPanel } from '@/pages/admin/ui/FormularEditor/FeldPanel';
import type { Armed } from '@/pages/admin/ui/FormularEditor/feldPanelTypen';
import { ListenGruppen } from '@/pages/admin/ui/FormularEditor/ListenGruppen';
import { TabellenBlock } from '@/pages/admin/ui/FormularEditor/TabellenBlock';
import { klick, knoepfe, leereVorschau, waehle, zeige } from './editorHelfer';

beforeAll(async () => {
  await ladeAdminFeatures();
});

/** Tippt Zeichen für Zeichen: jedes hängt sich an das an, was das Feld gerade zeigt. */
function tippe(feld: () => HTMLInputElement, text: string): void {
  for (const zeichen of text) flushSync(() => setzeWert(feld(), feld().value + zeichen));
}

const listenFeld =
  (c: ParentNode, label = 'Werte, durch Komma getrennt') =>
  () =>
    feldMitBeschriftung(c, label)!;

function rendereBlock(tabelle: TabellenDef, armed: Armed | null = null, bereiche: unknown[] = []) {
  const onArm = mock();
  const gerendert = zeige({ tabelle, seite: { felder: {}, bereiche } as unknown as SeitenDef }, (w, setze) => (
    <TabellenBlock
      name="t"
      tabelle={w.tabelle}
      seite={w.seite}
      onSeiteChange={seite => setze({ ...w, seite })}
      formular="bereitschaft"
      armed={armed}
      onArm={onArm}
      onChange={t => setze({ ...w, tabelle: t })}
      onDelete={() => undefined}
      onVonSeiteEntfernen={() => undefined}
      vorschau={leereVorschau}
      onSonderzeileUmbenannt={() => undefined}
      onSonderzeileGeloescht={() => undefined}
    />
  ));
  return { ...gerendert, onArm };
}

const mitSpalten = (extra: Partial<TabellenDef> = {}) =>
  ({
    quelle: 'Daten.BE',
    startY: 100,
    hoehe: 16,
    maxZeilen: 5,
    spalten: ['Tag', 'Stunden', 'Km'].map((label, i) => ({ key: label, label, x: i, size: 8 })),
    sonderzeilen: {
      S: {
        zellen: [0, 1, 2].map(spaltenIndex => ({ spaltenIndex, art: 'kopf', size: spaltenIndex + 1 })),
      },
    },
    ...extra,
  }) as unknown as TabellenDef;

/** Je Zelle die Beschriftung der Spalte, auf die sie zeigt, und ihre Kennung (`size`). */
const zellen = (t: TabellenDef) => t.sonderzeilen!.S!.zellen.map(z => `${t.spalten[z.spaltenIndex]!.label}:${z.size}`);

describe('Komma-Felder', () => {
  it('Werte-Liste der Bedingung: Kommas lassen sich tippen', () => {
    const { container, stand } = zeige(
      { key: 'k', x: 0, size: 8, wenn: { feld: 'PrivatKm', werte: [] as string[], dann: 'X' } },
      (w, setze) => (
        <AnkreuzBedingung
          spalte={w}
          zeilenFelder={katalogZeilenFelder('bereitschaft', 'Daten.BE')}
          andereBerechnete={[]}
          onChange={s => setze(s as typeof w)}
        />
      ),
    );

    tippe(listenFeld(container), '8, 10');
    expect(listenFeld(container)().value).toBe('8, 10');
    expect(stand.wert.wenn.werte).toEqual(['8', '10']);
  });

  it('Tabellenfilter: Kommas lassen sich tippen, ein Feldwechsel leert das Feld', () => {
    const { container, stand } = rendereBlock(mitSpalten({ filter: { feld: 'PrivatKm', werte: [] } }));

    tippe(listenFeld(container), '8,10');
    expect(listenFeld(container)().value).toBe('8,10');
    expect(stand.wert.tabelle.filter!.werte).toEqual(['8', '10']);

    const andere = katalogZeilenFelder('bereitschaft', 'Daten.BE').find(f => f.pfad === 'Beginn')!.pfad;
    waehle(feldMitBeschriftung<HTMLSelectElement>(container, 'Filterfeld')!, andere);
    expect(listenFeld(container)().value).toBe('');
  });

  it('Listen-Schlüssel: Kommas lassen sich tippen, eine leere Liste wird nicht gespeichert', () => {
    const label = 'Schlüssel, durch Komma getrennt';
    const { container, stand } = zeige(
      { quelle: 'n', schluessel: 'c', wert: 'w' } as NonNullable<TabellenDef['listen']>[string],
      (w, setze) => (
        <ListenGruppen
          tabelle={{ listen: { g: w }, spalten: [] } as unknown as TabellenDef}
          formular="ez"
          onVorlage={() => undefined}
          onChange={t => setze(t.listen!.g!)}
        />
      ),
    );

    tippe(listenFeld(container, label), '040, 041');
    expect(stand.wert.auswahl).toEqual(['040', '041']);

    flushSync(() => setzeWert(listenFeld(container, label)(), ''));
    expect(stand.wert.auswahl).toBeUndefined();
  });
});

describe('Spalten löschen und verschieben', () => {
  it('die Sonderzeilen-Zellen bleiben bei ihrer Spalte', () => {
    const { container, stand } = rendereBlock(mitSpalten());

    klick(knoepfe(container, 'Nach unten')[0]);
    expect(zellen(stand.wert.tabelle)).toEqual(['Tag:1', 'Stunden:2', 'Km:3']);

    klick(knoepfe(container, 'Spalte löschen')[1]); // „Tag“ steht jetzt an zweiter Stelle
    expect(zellen(stand.wert.tabelle)).toEqual(['Stunden:2', 'Km:3']);
  });

  it('bei eigenen Spalten je Seite bleibt die Tabelle unberührt', () => {
    const tabelle = mitSpalten();
    const { container, stand } = rendereBlock(tabelle, null, [{ tabelle: 't', spalten: [...tabelle.spalten] }]);

    klick(knoepfe(container, 'Spalte löschen')[0]);
    expect(stand.wert.tabelle).toEqual(tabelle);
    expect(stand.wert.seite.bereiche[0]!.spalten).toHaveLength(2);
  });

  it('entschärft nur, wenn an der scharfen Stelle danach eine andere Spalte steht', () => {
    const scharf: Armed = { bereich: 'spalte', tabelle: 't', index: 1 };
    const unbeteiligt = rendereBlock(mitSpalten(), scharf);
    klick(knoepfe(unbeteiligt.container, 'Spalte löschen')[2]);
    expect(unbeteiligt.onArm).not.toHaveBeenCalled();

    const betroffen = rendereBlock(mitSpalten(), scharf);
    klick(knoepfe(betroffen.container, 'Spalte löschen')[0]);
    expect(betroffen.onArm).toHaveBeenCalledWith(null);

    const verschoben = rendereBlock(mitSpalten(), scharf);
    klick(knoepfe(verschoben.container, 'Nach oben')[1]);
    expect(verschoben.onArm).toHaveBeenCalledWith(null);
  });
});

describe('FeldPanel: Tabelle anlegen', () => {
  it('nimmt den nächsten freien Namen', () => {
    const onTabellenChange = mock();
    const vorhanden = { tabelle2: mitSpalten() };
    const { container } = zeige(null, () => (
      <FeldPanel
        formular="bereitschaft"
        seite={{ felder: {}, bereiche: [] } as unknown as SeitenDef}
        onSeiteChange={() => undefined}
        tabellen={vorhanden}
        onTabellenChange={onTabellenChange}
        armed={null}
        onArm={() => undefined}
        vorschau={leereVorschau}
        onSonderzeileUmbenannt={() => undefined}
        onSonderzeileGeloescht={() => undefined}
        onTabelleGeloescht={() => undefined}
      />
    ));

    klick(knoepfe(container, '+ Tabelle')[0]);
    expect(Object.keys(onTabellenChange.mock.calls[0]![0])).toEqual(['tabelle2', 'tabelle3']);
  });
});
