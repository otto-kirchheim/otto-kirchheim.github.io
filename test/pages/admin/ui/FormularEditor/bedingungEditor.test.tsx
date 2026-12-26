import { beforeAll, describe, expect, it } from 'bun:test';
import '@/app/features';
import { ladeAdminFeatures } from '@/pages/admin/adminFeatures';
import { feldMitBeschriftung, klickeCheckbox, setzeWert } from '@test/reactRender';

import type { Feld, Spalte } from '@otto-kirchheim/nebengeld-shared';
import { AnkreuzBedingung, FeldAnkreuzBedingung } from '@/pages/admin/ui/FormularEditor/bedingungEditor';
import {
  istBooleanFeld,
  katalogFelder,
  katalogZeilenFelder,
  werteAuswahl,
} from '@/pages/admin/ui/FormularEditor/datenKatalog';
import { trifftBedingung } from '@/shared/lib/pdf/aggregatoren';
import { klick, knoepfe, waehle, zeige } from './editorHelfer';

beforeAll(async () => {
  await ladeAdminFeatures();
});

const auswahlFeld = (c: ParentNode) => feldMitBeschriftung<HTMLSelectElement>(c, 'Geprüftes Feld')!;

describe('AnkreuzBedingung', () => {
  const spalte = (wenn: Partial<NonNullable<Spalte['wenn']>> = {}): Spalte =>
    ({ key: 'kreuz', x: 0, size: 8, label: 'Alt', wenn: { feld: 'LRE', werte: [], dann: 'X', ...wenn } }) as Spalte;

  const rendere = (start: Spalte = spalte(), andere = [{ pfad: 'summe', label: 'Summe Zeile', gruppe: 'Berechnet' }]) =>
    zeige(start, (wert, setze) => (
      <AnkreuzBedingung
        spalte={wert}
        zeilenFelder={katalogZeilenFelder('bereitschaft', 'Daten.BE')}
        andereBerechnete={andere}
        onChange={setze}
      />
    ));

  it('der Titel folgt jedem Wechsel des geprüften Felds, auch nach einem früheren Wechsel', () => {
    const { container, stand } = rendere();

    waehle(auswahlFeld(container), 'PrivatKm');
    expect(stand.wert.label).toBe('Privat-km');
    expect(stand.wert.wenn).toMatchObject({ feld: 'PrivatKm', werte: [], dann: 'X' });

    waehle(auswahlFeld(container), 'summe');
    expect(stand.wert.label).toBe('Summe Zeile');
  });

  it('bietet bei Feldern mit fester Werteliste Checkboxen und pflegt die Auswahl', () => {
    const { container, stand } = rendere();
    const [erster, zweiter] = werteAuswahl('LRE');
    const haken = (wert: string) => feldMitBeschriftung(container, wert)!;

    klickeCheckbox(haken(erster), true);
    klickeCheckbox(haken(zweiter), true);
    expect(stand.wert.wenn?.werte).toEqual([erster, zweiter]);

    klickeCheckbox(haken(erster), false);
    expect(stand.wert.wenn?.werte).toEqual([zweiter]);
  });

  it('trennt freie Werte am Komma und trägt das Zeichen ein', () => {
    const { container, stand } = rendere(spalte({ feld: 'PrivatKm' }));

    setzeWert(feldMitBeschriftung(container, 'Werte, durch Komma getrennt')!, '8, 10 ,,');
    setzeWert(feldMitBeschriftung(container, 'Zeichen')!, '✓');

    expect(stand.wert.wenn).toMatchObject({ werte: ['8', '10'], dann: '✓' });
  });

  it('wechselt zwischen Werte-Liste und Wertebereich, ohne beides zu behalten', () => {
    const { container, stand } = rendere(spalte({ feld: 'PrivatKm', werte: ['1'] }));

    klick(knoepfe(container, 'Wertebereich')[0]);
    expect(stand.wert.wenn).toMatchObject({ bereich: { von: '', bis: '' }, werte: undefined });

    setzeWert(feldMitBeschriftung(container, 'ab')!, '8:00');
    setzeWert(feldMitBeschriftung(container, 'bis vor')!, '14:00');
    expect(stand.wert.wenn?.bereich).toEqual({ von: '8:00', bis: '14:00' });

    klick(knoepfe(container, 'Werte-Liste')[0]);
    expect(stand.wert.wenn?.bereich).toBeUndefined();
    expect(stand.wert.wenn?.werte).toEqual([]);
  });

  it('prüft echte Ja/Nein-Felder mit einer Auswahl statt Werten', () => {
    const { container, stand } = zeige(spalte({ feld: 'DauerWohnung' }), (wert, setze) => (
      <AnkreuzBedingung
        spalte={wert}
        zeilenFelder={katalogZeilenFelder('ewt')}
        andereBerechnete={[]}
        onChange={setze}
      />
    ));

    waehle(auswahlFeld(container), 'Wohnung8bis14');
    expect(stand.wert.wenn?.werte).toEqual([true]);
    expect(stand.wert.label).toBe('Wohnung: 8-14h');

    waehle(feldMitBeschriftung<HTMLSelectElement>(container, 'Bedingung')!, 'false');
    expect(stand.wert.wenn?.werte).toEqual([false]);
    setzeWert(feldMitBeschriftung(container, 'Zeichen')!, 'O');
    expect(stand.wert.wenn?.dann).toBe('O');
  });

  it('prüft statt eines Felds eine Rechnung im Wertebereich und zurück', () => {
    const { container, stand } = rendere();

    klick(knoepfe(container, 'Berechnung')[0]);
    expect(stand.wert.wenn).toMatchObject({
      feld: undefined,
      werte: undefined,
      bereich: { von: '', bis: '' },
      berechnet: { op: 'zeitdifferenz', operanden: [] },
    });

    klick(knoepfe(container, '+ Operand')[0]);
    const erstesFeld = katalogZeilenFelder('bereitschaft', 'Daten.BE')[0].pfad;
    expect(stand.wert.wenn?.berechnet?.operanden).toEqual([erstesFeld]);

    klick(knoepfe(container, 'Feld')[0]);
    expect(stand.wert.wenn?.berechnet).toBeUndefined();
    expect(stand.wert.wenn?.feld).toBe(erstesFeld);
    expect(stand.wert.wenn?.bereich).toBeUndefined();
    expect(stand.wert.wenn?.werte).toEqual([]);
    expect(stand.wert.label).toBe(katalogZeilenFelder('bereitschaft', 'Daten.BE')[0].label);
  });

  it('der schon aktive Knopf „Feld“ lässt Werte und Wertebereich stehen', () => {
    const bereich = { von: '8:00', bis: '14:00' };
    const { container, stand } = rendere(spalte({ feld: 'PrivatKm', werte: undefined, bereich }));

    klick(knoepfe(container, 'Feld')[0]);
    expect(stand.wert).toEqual(spalte({ feld: 'PrivatKm', werte: undefined, bereich }));
  });

  it('ein Ja/Nein-Feld übernimmt keinen Wertebereich und wird angekreuzt', () => {
    const { container, stand } = zeige(
      spalte({ feld: 'DauerWohnung', werte: undefined, bereich: { von: '', bis: '' } }),
      (wert, setze) => (
        <AnkreuzBedingung
          spalte={wert}
          zeilenFelder={katalogZeilenFelder('ewt')}
          andereBerechnete={[]}
          onChange={setze}
        />
      ),
    );

    waehle(auswahlFeld(container), 'Wohnung8bis14');
    expect(stand.wert.wenn?.bereich).toBeUndefined();
    expect(trifftBedingung(stand.wert.wenn!, { Wohnung8bis14: true })).toBe(true);
  });
});

describe('FeldAnkreuzBedingung', () => {
  const rendere = () => {
    const start = {
      key: 'f',
      x: 0,
      y: 0,
      label: 'Alt',
      wenn: { feld: 'Jahr', werte: [], dann: 'X' },
    } as unknown as Feld;
    return zeige(start, (wert, setze) => (
      <FeldAnkreuzBedingung feld={wert} formular="bereitschaft" tabellen={{}} onChange={setze} />
    ));
  };

  it('der Titel folgt jedem Wechsel des geprüften Felds', () => {
    const { container, stand } = rendere();

    waehle(auswahlFeld(container), 'VorgabenU.Pers.Vorname');
    expect(stand.wert.label).toBe('Vorname');
    waehle(auswahlFeld(container), 'Monat');
    expect(stand.wert.label).toBe('Monat');
    expect(stand.wert.wenn).toMatchObject({ feld: 'Monat', werte: [], dann: 'X' });
  });

  it('prüft statt eines Felds eine Aggregation über alle Zeilen und zurück', () => {
    const { container, stand } = rendere();

    klick(knoepfe(container, 'Berechnung')[0]);
    expect(stand.wert.wenn).toMatchObject({
      feld: undefined,
      bereich: { von: '', bis: '' },
      berechnet: { op: 'summe', ueber: '$alle' },
    });
    waehle(feldMitBeschriftung<HTMLSelectElement>(container, 'Bezugsbereich')!, '$seite');
    expect(stand.wert.wenn?.berechnet?.ueber).toBe('$seite');

    klick(knoepfe(container, 'Feld')[0]);
    expect(stand.wert.wenn?.berechnet).toBeUndefined();
    expect(stand.wert.wenn?.feld).toBe(katalogFelder('bereitschaft')[0].pfad);
    expect(stand.wert.wenn?.bereich).toBeUndefined();
    expect(stand.wert.wenn?.werte).toEqual(istBooleanFeld(stand.wert.wenn!.feld!) ? [true] : []);
    expect(stand.wert.label).toBe(katalogFelder('bereitschaft')[0].label);
  });

  it('der schon aktive Knopf „Feld“ ändert nichts', () => {
    const { container, stand } = rendere();
    const vorher = stand.wert;

    klick(knoepfe(container, 'Feld')[0]);
    expect(stand.wert).toBe(vorher);
  });
});
