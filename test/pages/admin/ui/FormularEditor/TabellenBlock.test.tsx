import { beforeAll, describe, expect, it, mock } from 'bun:test';
import '@/app/features';
import { ladeAdminFeatures } from '@/pages/admin/adminFeatures';
import { felderMitBeschriftung, feldMitBeschriftung, klickeCheckbox, setzeWert } from '@test/reactRender';

import type { SeitenDef, TabellenDef } from '@otto-kirchheim/nebengeld-shared';
import { FeldPanel } from '@/pages/admin/ui/FormularEditor/FeldPanel';
import { TabellenBlock } from '@/pages/admin/ui/FormularEditor/TabellenBlock';
import type { Armed } from '@/pages/admin/ui/FormularEditor/feldPanelTypen';
import { werteAuswahl, type FormularCode } from '@/pages/admin/ui/FormularEditor/datenKatalog';
import { flushSync } from 'react-dom';
import { klick, knoepfe, leereVorschau, waehle, zeige } from './editorHelfer';

beforeAll(async () => {
  await ladeAdminFeatures();
});

type Stand = { tabelle: TabellenDef; seite: SeitenDef };

const tabelle = (extra: Partial<TabellenDef> = {}) =>
  ({ quelle: 'Daten.BE', startY: 100, hoehe: 16, maxZeilen: 5, spalten: [], ...extra }) as unknown as TabellenDef;

function rendere(start: Partial<Stand> = {}, formular: FormularCode = 'bereitschaft', armed: Armed | null = null) {
  const onArm = mock();
  const gerendert = zeige<Stand>(
    { tabelle: tabelle(), seite: { felder: {}, bereiche: [] } as unknown as SeitenDef, ...start },
    (wert, setze) => (
      <TabellenBlock
        name="t"
        tabelle={wert.tabelle}
        seite={wert.seite}
        onSeiteChange={seite => setze({ ...wert, seite })}
        formular={formular}
        armed={armed}
        onArm={onArm}
        onChange={t => setze({ ...wert, tabelle: t })}
        onDelete={() => undefined}
        onVonSeiteEntfernen={() => undefined}
        vorschau={leereVorschau}
        onSonderzeileUmbenannt={() => undefined}
        onSonderzeileGeloescht={() => undefined}
      />
    ),
  );
  return { ...gerendert, onArm };
}

const feld = (c: ParentNode, label: string) => feldMitBeschriftung(c, label)!;
const haken = (c: ParentNode, label: RegExp, i = 0) => felderMitBeschriftung(c, label)[i]!;
const trage = (el: HTMLInputElement, wert: string) => flushSync(() => setzeWert(el, wert));
const bereich = (s: Stand) => s.seite.bereiche[0]!;

describe('TabellenBlock: Platz auf der Seite', () => {
  it('ändert ohne „eigene je Seite“ die Tabelle, mit nur diese Seite', () => {
    const { container, stand } = rendere();

    klick(knoepfe(container, 'Mit Werten der Tabelle platzieren')[0]);
    expect(stand.wert.seite.bereiche).toEqual([{ tabelle: 't' }]);
    trage(feld(container, 'startY'), '120');
    expect(stand.wert.tabelle.startY).toBe(120);

    klickeCheckbox(haken(container, /^eigene je Seite$/), true);
    expect(bereich(stand.wert)).toMatchObject({ startY: 120, hoehe: 16, maxZeilen: 5 });
    trage(feld(container, 'startY'), '200');
    trage(feld(container, 'Höhe'), '0');
    trage(feld(container, 'Zeilen'), '2.6');
    expect(bereich(stand.wert)).toMatchObject({ startY: 200, hoehe: 0.1, maxZeilen: 3 });
    expect(stand.wert.tabelle).toMatchObject({ startY: 120, hoehe: 16, maxZeilen: 5 });

    klickeCheckbox(haken(container, /^eigene je Seite$/), false);
    expect(bereich(stand.wert).startY).toBeUndefined();
    expect(feld(container, 'startY').value).toBe('120');
  });

  it('eigene Spalten je Seite starten als Kopie und lassen die Tabelle unberührt', () => {
    const spalten = [
      { key: 'Tag', x: 1, size: 8 },
      { key: 'LRE', x: 2, size: 8 },
    ];
    const { container, stand } = rendere({
      tabelle: tabelle({ spalten } as unknown as Partial<TabellenDef>),
      seite: { felder: {}, bereiche: [{ tabelle: 't' }] } as unknown as SeitenDef,
    });
    const schluessel = () => bereich(stand.wert).spalten!.map(s => s.key);

    klickeCheckbox(haken(container, /^eigene je Seite$/, 1), true);
    expect(schluessel()).toEqual(['Tag', 'LRE']);

    klick(knoepfe(container, 'Nach unten')[0]);
    expect(schluessel()).toEqual(['LRE', 'Tag']);
    klick(knoepfe(container, 'Nach oben')[0]); // erste Zeile: bleibt
    expect(schluessel()).toEqual(['LRE', 'Tag']);
    klick(knoepfe(container, 'Spalte löschen')[0]);
    expect(schluessel()).toEqual(['Tag']);
    expect(stand.wert.tabelle.spalten.map(s => s.key)).toEqual(['Tag', 'LRE']);

    klickeCheckbox(haken(container, /^eigene je Seite$/, 1), false);
    expect(bereich(stand.wert).spalten).toBeUndefined();
  });

  it('vergibt neuen Spalten eindeutige Schlüssel', () => {
    const { container, stand } = rendere();

    for (let i = 0; i < 3; i++) klick(knoepfe(container, '+ Spalte')[0]);

    const [erster, ...rest] = stand.wert.tabelle.spalten.map(s => s.key);
    expect(rest).toEqual([`${erster}2`, `${erster}3`]);
  });
});

describe('TabellenBlock: Filter', () => {
  it('wechselt Werte mit dem Filterfeld und verschwindet beim Abwählen', () => {
    const { container, stand } = rendere();

    klickeCheckbox(feld(container, 'Nur bestimmte Zeilen'), true);
    expect(stand.wert.tabelle.filter?.werte).toEqual([]);

    waehle(feldMitBeschriftung<HTMLSelectElement>(container, 'Filterfeld')!, 'LRE');
    const [erster, zweiter] = werteAuswahl('LRE');
    klickeCheckbox(feld(container, erster), true);
    klickeCheckbox(feld(container, zweiter), true);
    klickeCheckbox(feld(container, erster), false);
    expect(stand.wert.tabelle.filter).toEqual({ feld: 'LRE', werte: [zweiter] });

    waehle(feldMitBeschriftung<HTMLSelectElement>(container, 'Filterfeld')!, 'PrivatKm');
    expect(stand.wert.tabelle.filter).toEqual({ feld: 'PrivatKm', werte: [] });
    trage(feld(container, 'Werte, durch Komma getrennt'), '8, 10,');
    expect(stand.wert.tabelle.filter?.werte).toEqual(['8', '10']);

    klickeCheckbox(feld(container, 'Nur bestimmte Zeilen'), false);
    expect(stand.wert.tabelle.filter).toBeUndefined();
  });
});

describe('TabellenBlock: Sonderzeilen platzieren und Vorlagen', () => {
  it('platziert eine Sonderzeile mehrfach mit eigenem Bezug je Platz', () => {
    const { container, stand, onArm } = rendere({
      tabelle: tabelle({ sonderzeilen: { Summe: { ueber: '$seite', zellen: [] } } } as Partial<TabellenDef>),
      seite: { felder: {}, bereiche: [{ tabelle: 't' }] } as unknown as SeitenDef,
    });

    klick(knoepfe(container, '+ Platzieren')[0]);
    klick(knoepfe(container, '+ Platzieren')[0]);
    expect(bereich(stand.wert).sonderzeilen).toEqual([
      { name: 'Summe', y: 100, ueber: '$seite' },
      { name: 'Summe', y: 100, ueber: '$seite' },
    ]);

    trage(felderMitBeschriftung(container, /^y$/)[1]!, '40');
    trage(felderMitBeschriftung(container, /^y2$/)[1]!, '55');
    waehle(felderMitBeschriftung<HTMLSelectElement>(container, /^Zeilenbezug/)[1]!, '$alle');
    expect(bereich(stand.wert).sonderzeilen![1]).toEqual({ name: 'Summe', y: 40, y2: 55, ueber: '$alle' });
    expect(bereich(stand.wert).sonderzeilen![0]).toEqual({ name: 'Summe', y: 100, ueber: '$seite' });

    klick(knoepfe(container, 'Diese Platzierung entfernen')[0]);
    expect(bereich(stand.wert).sonderzeilen).toEqual([{ name: 'Summe', y: 40, y2: 55, ueber: '$alle' }]);
    expect(onArm).not.toHaveBeenCalled();
  });

  it('schaltet nur die gewählte Platzierung scharf und entschärft beim Entfernen', () => {
    const platz = { name: 'Summe', y: 100, ueber: '$seite' };
    const { container, onArm } = rendere(
      {
        tabelle: tabelle({ sonderzeilen: { Summe: { ueber: '$seite', zellen: [] } } } as Partial<TabellenDef>),
        seite: { felder: {}, bereiche: [{ tabelle: 't', sonderzeilen: [platz, platz] }] } as unknown as SeitenDef,
      },
      'bereitschaft',
      { bereich: 'sonderzeile', tabelle: 't', index: 0 },
    );
    const scharf = () =>
      [...container.querySelectorAll('button')].filter(b => b.textContent?.includes('Band über diese Zeile'));

    klick(scharf()[1]!);
    expect(onArm).toHaveBeenLastCalledWith({ bereich: 'sonderzeile', tabelle: 't', index: 1 });
    klick(scharf()[0]!);
    expect(onArm).toHaveBeenLastCalledWith(null);

    onArm.mockClear();
    klick(knoepfe(container, 'Diese Platzierung entfernen')[1]);
    expect(onArm).toHaveBeenCalledWith(null);
  });

  it('legt aus einer Listen-Vorlage Gruppe und Spaltenplätze in einem Zug an', () => {
    const { container, stand } = rendere({ tabelle: tabelle({ quelle: 'Daten.N' }) }, 'ez');
    const vorlage = [...container.querySelectorAll('button')].find(b => b.textContent?.includes('Erschwernis'))!;

    klick(vorlage);

    const { listen, spalten } = stand.wert.tabelle;
    expect(Object.keys(listen!)).toEqual(['erschwernis']);
    expect(spalten.length).toBeGreaterThan(0);
    expect(spalten.map(s => s.listenPlatz)).toEqual(spalten.map((_, index) => ({ gruppe: 'erschwernis', index })));
  });
});

describe('FeldPanel: Tabelle löschen', () => {
  it('meldet die Löschung in einem Schritt statt Tabellen und Seite nacheinander', () => {
    const [onTabelleGeloescht, onTabellenChange, onSeiteChange] = [mock(), mock(), mock()];
    const { container } = zeige(null, () => (
      <FeldPanel
        formular="bereitschaft"
        seite={{ felder: {}, bereiche: [{ tabelle: 't' }] } as unknown as SeitenDef}
        onSeiteChange={onSeiteChange}
        tabellen={{ t: tabelle() }}
        onTabellenChange={onTabellenChange}
        armed={null}
        onArm={() => undefined}
        vorschau={leereVorschau}
        onSonderzeileUmbenannt={() => undefined}
        onSonderzeileGeloescht={() => undefined}
        onTabelleGeloescht={onTabelleGeloescht}
      />
    ));

    klick([...container.querySelectorAll('button')].find(b => b.textContent?.includes('Tabelle löschen'))!);

    expect(onTabelleGeloescht.mock.calls).toEqual([['t']]);
    expect(onTabellenChange).not.toHaveBeenCalled();
    expect(onSeiteChange).not.toHaveBeenCalled();
  });
});
