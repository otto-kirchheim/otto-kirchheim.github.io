import { beforeAll, describe, expect, it, mock } from 'bun:test';
import '@/app/features';
import { ladeAdminFeatures } from '@/pages/admin/adminFeatures';
import { feldMitBeschriftung, setzeWert } from '@test/reactRender';

import type { Feld, TabellenDef } from '@otto-kirchheim/nebengeld-shared';
import { FeldListe } from '@/pages/admin/ui/FormularEditor/FeldZeile';
import { flushSync } from 'react-dom';
import { klick, knoepfe, leereVorschau, waehle, zeige } from './editorHelfer';

beforeAll(async () => {
  await ladeAdminFeatures();
});

const tabellen = {
  erste: {
    quelle: 'Daten.N',
    hoehe: 16,
    spalten: [],
    listen: { erschwernis: { quelle: 'Zulagen', schluessel: 'Typ', wert: 'Wert' } },
  },
  zweite: {
    quelle: 'Daten.N',
    hoehe: 16,
    spalten: [],
    listen: { leistung: { quelle: 'Zulagen', schluessel: 'Typ', wert: 'Wert' } },
  },
} as unknown as Record<string, TabellenDef>;

function rendere(felder: Record<string, Feld> = {}) {
  const onArm = mock();
  const gerendert = zeige(felder, (wert, setze) => (
    <FeldListe
      felder={wert}
      formular="ewt"
      tabellen={tabellen}
      armed={null}
      onArm={onArm}
      onChange={setze}
      vorschau={leereVorschau}
    />
  ));
  return { ...gerendert, onArm };
}

const basis: Feld = { x: 1, y: 2, size: 10 };
const auswahl = (c: ParentNode, label: string) => feldMitBeschriftung<HTMLSelectElement>(c, label)!;
const trage = (el: HTMLInputElement, wert: string) => flushSync(() => setzeWert(el, wert));

describe('FeldListe', () => {
  it('legt Vorlagen unter freien Schlüsseln an, schaltet sie scharf und löscht sie', () => {
    const { container, stand, onArm } = rendere();

    klick(knoepfe(container, '+ Feld')[0]);
    klick(knoepfe(container, '+ Feld')[0]);
    klick(knoepfe(container, '+ Übertrag')[0]);

    expect(Object.keys(stand.wert)).toEqual(['feld', 'feld2', 'uebertrag']);
    expect(stand.wert.uebertrag!.berechnet).toEqual({ op: 'summe', ueber: '$bisher' });
    expect(onArm).toHaveBeenLastCalledWith({ bereich: 'feld', key: 'uebertrag' });

    klick(knoepfe(container, 'Feld löschen')[0]);
    expect(Object.keys(stand.wert)).toEqual(['feld2', 'uebertrag']);
  });

  it('benennt beim Wählen des Datenfelds um, ohne die Reihenfolge zu ändern', () => {
    const { container, stand } = rendere({ feld: { ...basis }, Monat: { ...basis } });
    const erstes = () => auswahl(container, 'Datenfeld');

    expect([...erstes().options].find(o => o.value === 'Monat')!.disabled).toBe(true);
    waehle(erstes(), 'VorgabenU.Pers.OE');

    expect(Object.keys(stand.wert)).toEqual(['VorgabenU.Pers.OE', 'Monat']);
    expect(stand.wert['VorgabenU.Pers.OE']!.format).toBe('@oe');
  });

  it('nimmt einen freien Datenpfad, aber keinen bereits belegten', () => {
    const { container, stand } = rendere({ feld: { ...basis }, belegt: { ...basis } });
    const frei = () => feldMitBeschriftung(container, 'Freier Datenpfad')!;

    trage(frei(), 'belegt');
    expect(Object.keys(stand.wert)).toEqual(['feld', 'belegt']);
    trage(frei(), 'eigener.Pfad');
    expect(Object.keys(stand.wert)).toEqual(['eigener.Pfad', 'belegt']);
  });

  it('behält beim Wechsel der Art nur die Angaben der gewählten Art', () => {
    const { container, stand } = rendere({ feld: { ...basis } });
    const art = (name: string) => klick(knoepfe(container, name)[0]!);
    const inhalte = () =>
      (['text', 'berechnet', 'wenn', 'quellen', 'listenKopf'] as const).filter(k => stand.wert.feld![k] !== undefined);

    art('Text');
    expect(inhalte()).toEqual(['text']);
    art('Mehrere');
    expect(inhalte()).toEqual(['quellen']);
    art('Summe');
    expect(inhalte()).toEqual(['berechnet']);
    art('Ankreuzen');
    expect(inhalte()).toEqual(['wenn']);
    art('Überschrift');
    expect(inhalte()).toEqual(['listenKopf']);
    art('Datenfeld');
    expect(inhalte()).toEqual([]);
  });

  it('richtet eine Überschrift auf Tabelle, Gruppe und Platz aus', () => {
    const { container, stand } = rendere({ feld: { ...basis } });

    klick(knoepfe(container, 'Überschrift')[0]);
    expect(stand.wert.feld!.listenKopf).toEqual({ tabelle: 'erste', gruppe: 'erschwernis', index: 0 });

    waehle(auswahl(container, 'Tabelle'), 'zweite');
    expect(stand.wert.feld!.listenKopf).toEqual({ tabelle: 'zweite', gruppe: 'leistung', index: 0 });

    trage(feldMitBeschriftung(container, 'Platz')!, '3');
    expect(stand.wert.feld!.listenKopf!.index).toBe(2);
    trage(feldMitBeschriftung(container, 'Platz')!, '0');
    expect(stand.wert.feld!.listenKopf!.index).toBe(0);
  });

  it('setzt Text zusammen und fügt Datenpfade an der Cursorposition ein', () => {
    const { container, stand } = rendere({ feld: { ...basis, text: 'ab' } });
    const eingabe = container.querySelector<HTMLInputElement>('input[placeholder^="z.B. Übertrag"]')!;
    eingabe.setSelectionRange(1, 1);

    waehle(auswahl(container, 'Datenpfad an der Cursorposition einfügen'), 'Monat');

    expect(stand.wert.feld!.text).toBe('a{Monat}b');
  });

  it('verbindet mehrere Teile mit wählbarem oder eigenem Trennzeichen', () => {
    const { container, stand } = rendere({ feld: { ...basis } });

    klick(knoepfe(container, 'Mehrere')[0]);
    expect(stand.wert.feld).toMatchObject({ quellen: ['feld'], trenner: ', ' });

    klick(knoepfe(container, '+ Teil')[0]);
    expect(stand.wert.feld!.quellen).toHaveLength(2);
    klick(knoepfe(container, '×')[0]);
    expect(stand.wert.feld!.quellen).toEqual(['Jahr']);

    waehle(auswahl(container, 'Trennzeichen'), '__frei');
    expect(stand.wert.feld!.trenner).toBe('');
    trage(feldMitBeschriftung(container, 'Zeichen')!, '+');
    expect(stand.wert.feld!.trenner).toBe('+');
  });

  it('meldet ein fehlerhaftes Format im festen Text und pflegt den Anzeigenamen', () => {
    const { container, stand } = rendere({ feld: { ...basis, text: '{Monat:quatsch}' } });

    const textFeld = () => container.querySelector<HTMLInputElement>('input[placeholder^="z.B. Übertrag"]')!;
    expect(textFeld().getAttribute('data-custom-validity')).toBe('invalid');
    trage(textFeld(), '{Monat:00}');
    expect(textFeld().getAttribute('data-custom-validity')).not.toBe('invalid');

    trage(feldMitBeschriftung(container, 'Anzeigename (nur für diese Liste)')!, 'Kopfzeile');
    expect(stand.wert.feld!.label).toBe('Kopfzeile');
    trage(feldMitBeschriftung(container, 'Anzeigename (nur für diese Liste)')!, '');
    expect(stand.wert.feld!.label).toBeUndefined();
  });
});
