import { describe, expect, it, mock } from 'bun:test';
import { feldMitBeschriftung, klickeCheckbox, setzeWert } from '@test/reactRender';

import type { TabellenDef } from '@otto-kirchheim/nebengeld-shared';
import { SonderZeilen } from '@/pages/admin/ui/FormularEditor/SonderZeilen';
import { klick, knoepfe, leereVorschau, tippeUndVerlasse, waehle, zeige } from './editorHelfer';

const tabelle = (extra: Partial<TabellenDef> = {}) =>
  ({
    quelle: 'zeilen',
    hoehe: 16,
    spalten: [
      { key: 'a', label: 'Stunden', x: 0, breite: 10, size: 8 },
      { key: '', label: 'Platz', x: 10, breite: 10, size: 8, listenPlatz: { gruppe: 'erschwernis', index: 0 } },
    ],
    ...extra,
  }) as unknown as TabellenDef;

const rendere = (start: TabellenDef = tabelle(), onUmbenennen = mock()) =>
  zeige(start, (wert, setze) => (
    <SonderZeilen
      tabelle={wert}
      tabelleName="t"
      vorschau={leereVorschau}
      onChange={setze}
      onUmbenennen={onUmbenennen}
      onLoeschen={name => {
        const rest = { ...wert.sonderzeilen };
        delete rest[name];
        setze({ ...wert, sonderzeilen: Object.keys(rest).length > 0 ? rest : undefined });
      }}
    />
  ));

const art = (c: ParentNode, spalte: string) => feldMitBeschriftung<HTMLSelectElement>(c, `Art der Zelle: ${spalte}`)!;
const eine = () => tabelle({ sonderzeilen: { Kopf: { ueber: '$alle', zellen: [] } } });

describe('SonderZeilen', () => {
  it('legt Sonderzeilen mit freiem Namen an und entfernt die Sammlung mit der letzten', () => {
    const { container, stand } = rendere();

    klick(knoepfe(container, '+ Sonderzeile')[0]);
    klick(knoepfe(container, '+ Sonderzeile')[0]);
    expect(Object.keys(stand.wert.sonderzeilen!)).toEqual(['Sonderzeile', 'Sonderzeile 2']);
    expect(stand.wert.sonderzeilen!.Sonderzeile).toEqual({ ueber: '$alle', zellen: [] });

    klick(knoepfe(container, 'Sonderzeile löschen')[1]);
    klick(knoepfe(container, 'Sonderzeile löschen')[0]);
    expect(stand.wert.sonderzeilen).toBeUndefined();
  });

  it('bietet Geld- und bereinigte Summen nur an dynamischen Spaltenplätzen', () => {
    const { container } = rendere(eine());
    const werte = (spalte: string) => [...art(container, spalte).options].map(o => o.value);

    expect(werte('Stunden')).toEqual(['', 'kopf', 'summe']);
    expect(werte('Platz')).toEqual(['', 'kopf', 'summe', 'bereinigt', 'summeGeld']);
  });

  it('pflegt Darstellung einer Zelle und entfernt sie bei „kein Wert“', () => {
    const { container, stand } = rendere(eine());
    const zellen = () => stand.wert.sonderzeilen!.Kopf!.zellen;

    waehle(art(container, 'Stunden'), 'summe');
    setzeWert(container.querySelector<HTMLInputElement>('input[type="number"]')!, '12');
    for (const label of ['Fett', 'Kursiv', 'Unterstr.', 'auto. verkleinern'])
      klickeCheckbox(feldMitBeschriftung(container, label)!, true);
    waehle(
      feldMitBeschriftung<HTMLSelectElement>(
        container,
        'Ausrichtung dieser Zelle -- ohne Auswahl gilt die Ausrichtung der Spalte',
      )!,
      'rechts',
    );
    expect(zellen()).toEqual([
      {
        spaltenIndex: 0,
        art: 'summe',
        size: 12,
        fett: true,
        kursiv: true,
        unterstrichen: true,
        autoGroesse: true,
        align: 'rechts',
      },
    ]);

    klickeCheckbox(feldMitBeschriftung(container, 'Fett')!, false);
    setzeWert(container.querySelector<HTMLInputElement>('input[type="number"]')!, '');
    expect(zellen()[0]).toMatchObject({ kursiv: true });
    expect(zellen()[0]!.fett).toBeUndefined();
    expect(zellen()[0]!.size).toBeUndefined();

    waehle(art(container, 'Stunden'), '');
    expect(zellen()).toEqual([]);
  });

  it('zeigt nach dem Löschen den Namen der nachgerückten Zeile und benennt sie nicht um', () => {
    const onUmbenennen = mock();
    const { container, stand } = rendere(
      tabelle({ sonderzeilen: { Kopf: { zellen: [] }, Fuss: { zellen: [] } } }),
      onUmbenennen,
    );
    const name = () => feldMitBeschriftung(container, 'Name der Sonderzeile')!;

    klick(knoepfe(container, 'Sonderzeile löschen')[0]);
    expect(Object.keys(stand.wert.sonderzeilen!)).toEqual(['Fuss']);
    expect(name().value).toBe('Fuss');

    tippeUndVerlasse(name(), name().value);
    expect(onUmbenennen).not.toHaveBeenCalled();
  });

  it('behält beim Wechsel der Zellenart die Darstellung', () => {
    const darstellung = {
      format: '#.##0,00',
      size: 12,
      align: 'rechts',
      fett: true,
      kursiv: true,
      unterstrichen: true,
      autoGroesse: true,
    } as const;
    const { container, stand } = rendere(
      tabelle({ sonderzeilen: { Kopf: { zellen: [{ spaltenIndex: 0, art: 'summe', ...darstellung }] } } }),
    );

    waehle(art(container, 'Stunden'), 'kopf');
    expect(stand.wert.sonderzeilen!.Kopf!.zellen).toEqual([{ spaltenIndex: 0, art: 'kopf', ...darstellung }]);
  });

  it('übernimmt neue Namen erst beim Verlassen und verwirft leere oder vergebene', () => {
    const onUmbenennen = mock();
    const { container } = rendere(
      tabelle({ sonderzeilen: { Kopf: { zellen: [] }, Fuss: { zellen: [] } } }),
      onUmbenennen,
    );
    const name = () => feldMitBeschriftung(container, 'Name der Sonderzeile')!;

    tippeUndVerlasse(name(), '  ');
    tippeUndVerlasse(name(), 'Fuss');
    expect(onUmbenennen).not.toHaveBeenCalled();
    expect(name().value).toBe('Kopf');

    tippeUndVerlasse(name(), ' Titel ');
    expect(onUmbenennen.mock.calls).toEqual([['Kopf', 'Titel']]);
  });
});
