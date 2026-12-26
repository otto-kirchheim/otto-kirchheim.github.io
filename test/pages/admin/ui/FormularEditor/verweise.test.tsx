import { beforeAll, describe, expect, it } from 'bun:test';
import '@/app/features';
import { ladeAdminFeatures } from '@/pages/admin/adminFeatures';
import { feldMitBeschriftung, klickeCheckbox } from '@test/reactRender';

import type { Berechnet, Feld, Spalte, TabellenDef } from '@otto-kirchheim/nebengeld-shared';
import { AggregationEditor } from '@/pages/admin/ui/FormularEditor/aggregationUndRechnung';
import { FeldListe } from '@/pages/admin/ui/FormularEditor/FeldZeile';
import { SpalteZeile } from '@/pages/admin/ui/FormularEditor/SpalteZeile';
import { leereVorschau, waehle, zeige } from './editorHelfer';

beforeAll(async () => {
  await ladeAdminFeatures();
});

const tabellen = {
  neu: { quelle: 'Daten.N', listen: { zulagen: { quelle: 'Zulagen', schluessel: 'c', wert: 'w' } }, spalten: [] },
} as unknown as Record<string, TabellenDef>;

const auswahl = (c: ParentNode, label: string) => feldMitBeschriftung<HTMLSelectElement>(c, label)!;
const gezeigt = (s: HTMLSelectElement) => s.options[s.selectedIndex]?.textContent;

describe('Verweise auf Gelöschtes bleiben sichtbar', () => {
  it('Überschrift-Feld: fehlende Tabelle und Gruppe statt der ersten vorhandenen', () => {
    const start = { x: 0, y: 0, size: 8, listenKopf: { tabelle: 'alt', gruppe: 'weg', index: 0 } } as Feld;
    const { container, stand } = zeige<Record<string, Feld>>({ kopf: start }, (felder, setze) => (
      <FeldListe
        felder={felder}
        formular="ez"
        tabellen={tabellen}
        armed={null}
        onArm={() => undefined}
        vorschau={leereVorschau}
        onChange={setze}
      />
    ));

    expect(gezeigt(auswahl(container, 'Tabelle'))).toBe('alt (fehlt)');
    expect(gezeigt(auswahl(container, 'Listen-Gruppe'))).toBe('weg (fehlt)');
    waehle(auswahl(container, 'Tabelle'), 'neu');
    expect(stand.wert.kopf.listenKopf).toMatchObject({ tabelle: 'neu', gruppe: 'zulagen' });
  });

  it('Spaltenplatz: gelöschte Gruppe', () => {
    const start = { key: '', x: 0, size: 8, listenPlatz: { gruppe: 'weg', index: 0 } } as Spalte;
    const { container, stand } = zeige(start, (spalte, setze) => (
      <SpalteZeile
        spalte={spalte}
        tabellenName="neu"
        formular="ez"
        quelle="Daten.N"
        andereBerechnete={[]}
        armed={null}
        index={0}
        beispielZeile={{}}
        listen={tabellen.neu!.listen}
        vorschau={leereVorschau}
        onArm={() => undefined}
        onChange={setze}
        onDelete={() => undefined}
        onMove={() => undefined}
      />
    ));

    expect(gezeigt(auswahl(container, 'Listen-Gruppe'))).toBe('weg (fehlt)');
    waehle(auswahl(container, 'Listen-Gruppe'), 'zulagen');
    expect(stand.wert.listenPlatz?.gruppe).toBe('zulagen');
  });

  it('Summe: gelöschte Liste wird benannt, eine gelöschte Teiltabelle lässt sich abwählen', () => {
    const liste = zeige(
      { op: 'summe', ueber: '$alle', liste: { tabelle: 'alt', gruppe: 'weg' } } as Berechnet,
      (wert, setze) => <AggregationEditor wert={wert} formular="ez" tabellen={tabellen} onChange={setze} />,
    );
    expect(gezeigt(auswahl(liste.container, 'Feld oder Liste'))).toBe('alt · weg (fehlt)');

    const teil = zeige({ op: 'summe', ueber: '$alle', tabellen: ['alt'] } as Berechnet, (wert, setze) => (
      <AggregationEditor wert={wert} formular="ez" tabellen={tabellen} onChange={setze} />
    ));
    klickeCheckbox(feldMitBeschriftung(teil.container, 'alt (fehlt)')!, false);
    expect(teil.stand.wert.tabellen).toBeUndefined();
  });
});
