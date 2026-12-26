import { beforeAll, describe, expect, it } from 'bun:test';
import '@/app/features';
import { ladeAdminFeatures } from '@/pages/admin/adminFeatures';
import { felderMitBeschriftung, feldMitBeschriftung, klickeCheckbox, setzeWert } from '@test/reactRender';

import type { Berechnet, TabellenDef, ZeilenBerechnet } from '@otto-kirchheim/nebengeld-shared';
import { AggregationEditor, Rechnung } from '@/pages/admin/ui/FormularEditor/aggregationUndRechnung';
import { klick, knoepfe, waehle, zeige } from './editorHelfer';

beforeAll(async () => {
  await ladeAdminFeatures();
});

const tabellen = {
  zulagen: {
    quelle: 'zeilen',
    hoehe: 16,
    spalten: [
      { key: 'platz', label: 'Schmutz', x: 0, breite: 10, listenPlatz: { gruppe: 'erschwernis', index: 0 } },
      { key: 'betrag', label: 'Betrag', x: 10, breite: 10, berechnet: { op: 'produkt', operanden: [] } },
    ],
    listen: { erschwernis: { quelle: 'Zulagen', schluessel: 'Typ', wert: 'Wert' } },
  },
  leer: { quelle: 'zeilen', hoehe: 16, spalten: [] },
} as unknown as Record<string, TabellenDef>;

const feldAuswahl = (c: ParentNode) => feldMitBeschriftung<HTMLSelectElement>(c, 'Feld oder Liste')!;
const werte = (auswahl: HTMLSelectElement) => [...auswahl.options].map(o => o.value);

describe('AggregationEditor', () => {
  const rendere = (start: Berechnet = { op: 'summe', ueber: '$alle' }) =>
    zeige(start, (wert, setze) => <AggregationEditor wert={wert} formular="ez" tabellen={tabellen} onChange={setze} />);

  it('speichert jede Listen-Auswahl so, dass sie wieder als gewählt angezeigt wird', () => {
    const { container, stand } = rendere();
    const erwartet = [
      ['liste:zulagen:erschwernis:0', { tabelle: 'zulagen', gruppe: 'erschwernis', index: 0, art: 'summe' }],
      ['liste:zulagen:erschwernis:0:geld', { tabelle: 'zulagen', gruppe: 'erschwernis', index: 0, art: 'summeGeld' }],
      ['liste:zulagen:erschwernis:gesamt:bereinigt', { tabelle: 'zulagen', gruppe: 'erschwernis', art: 'bereinigt' }],
    ] as const;

    for (const [key, liste] of erwartet) {
      waehle(feldAuswahl(container), key);
      expect(stand.wert.liste).toEqual(liste);
      expect(feldAuswahl(container).value).toBe(key);
    }

    waehle(feldAuswahl(container), 'betrag');
    expect(stand.wert).toMatchObject({ feld: 'betrag', liste: undefined });
    waehle(feldAuswahl(container), '');
    expect(stand.wert.feld).toBeUndefined();
  });

  it('bietet Listen-Summen nur bei der Rechenart Summe an', () => {
    const { container, stand } = rendere();
    expect(werte(feldAuswahl(container)).some(w => w.startsWith('liste:'))).toBe(true);

    waehle(feldMitBeschriftung<HTMLSelectElement>(container, 'Rechenart')!, 'anzahl');

    expect(stand.wert.op).toBe('anzahl');
    expect(werte(feldAuswahl(container)).some(w => w.startsWith('liste:'))).toBe(false);
  });

  it('grenzt auf Tabellen ein und verwirft dabei die bisherige Feldwahl', () => {
    const { container, stand } = rendere({ op: 'summe', ueber: '$alle', feld: 'betrag' });

    klickeCheckbox(feldMitBeschriftung(container, 'leer')!, true);
    expect(stand.wert).toMatchObject({ tabellen: ['leer'], feld: undefined, liste: undefined });
    expect(werte(feldAuswahl(container))).not.toContain('betrag');
    expect(werte(feldAuswahl(container)).some(w => w.startsWith('liste:'))).toBe(false);

    klickeCheckbox(feldMitBeschriftung(container, 'zulagen')!, true);
    expect(werte(feldAuswahl(container))).toContain('betrag');

    klickeCheckbox(feldMitBeschriftung(container, 'leer')!, false);
    klickeCheckbox(feldMitBeschriftung(container, 'zulagen')!, false);
    expect(stand.wert.tabellen).toBeUndefined();
  });

  it('fragt die Frist nur bei „Letztes Datum“ ab; leer bedeutet ohne Frist', () => {
    const { container, stand } = rendere();
    expect(feldMitBeschriftung(container, 'Tage')).toBeNull();

    waehle(feldMitBeschriftung<HTMLSelectElement>(container, 'Rechenart')!, 'letztesDatum');
    setzeWert(feldMitBeschriftung(container, 'Tage')!, '14');
    expect(stand.wert.maxTage).toBe(14);
    setzeWert(feldMitBeschriftung(container, 'Tage')!, '');
    expect(stand.wert.maxTage).toBeUndefined();
  });
});

describe('Rechnung', () => {
  const zeilenFelder = [
    { pfad: 'Beginn', label: 'Beginn', gruppe: 'Zeile' },
    { pfad: 'Ende', label: 'Ende', gruppe: 'Zeile' },
  ];
  const rendere = (start: ZeilenBerechnet = { op: 'differenz', operanden: [] }) =>
    zeige(start, (wert, setze) => <Rechnung wert={wert} zeilenFelder={zeilenFelder} onChange={setze} />);
  const operanden = (c: ParentNode) => felderMitBeschriftung<HTMLSelectElement>(c, /^Operand$/);

  it('hängt Operanden an, ändert Feld und Festwert und entfernt sie wieder', () => {
    const { container, stand } = rendere();

    klick(knoepfe(container, '+ Operand')[0]);
    klick(knoepfe(container, '+ Operand')[0]);
    waehle(operanden(container)[0], 'Ende');
    waehle(operanden(container)[1], '__zahl');
    setzeWert(feldMitBeschriftung(container, 'Zahlenwert')!, '1.5');
    expect(stand.wert.operanden).toEqual(['Ende', 1.5]);

    waehle(feldMitBeschriftung<HTMLSelectElement>(container, 'Rechenart')!, 'summe');
    expect(stand.wert.op).toBe('summe');

    klick(knoepfe(container, '×')[0]);
    expect(stand.wert.operanden).toEqual([1.5]);
  });

  it('schachtelt Zwischenrechnungen und ändert nur die innere', () => {
    const { container, stand } = rendere({ op: 'summe', operanden: ['Beginn'] });

    klick(knoepfe(container, '+ Zwischenrechnung')[0]);
    // Die innere Rechnung steht vor den Knöpfen der äußeren.
    klick(knoepfe(container, '+ Operand')[0]);
    expect(stand.wert.operanden).toEqual(['Beginn', { op: 'differenz', operanden: ['Beginn'] }]);

    waehle(operanden(container)[0], '__rechnung');
    expect(stand.wert.operanden[0]).toEqual({ op: 'differenz', operanden: [] });

    klick(container.querySelectorAll<HTMLButtonElement>('button[title="Zwischenrechnung entfernen"]')[1]);
    expect(stand.wert.operanden).toEqual([{ op: 'differenz', operanden: [] }]);
  });
});
