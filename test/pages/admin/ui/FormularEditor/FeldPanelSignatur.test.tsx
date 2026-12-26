import { describe, expect, it, vi } from 'bun:test';
import { render } from '@test/reactRender';
import type { Daten, Feld, SeitenDef } from '@otto-kirchheim/nebengeld-shared';
import { FeldPanel } from '@/pages/admin/ui/FormularEditor/FeldPanel';
import { findeSignaturFelder } from '@/pages/admin/ui/FormularEditor/feldPanelHelfer';

const feld = (extra: Partial<Feld> = {}): Feld => ({ x: 1, y: 2, size: 10, ...extra });
const takt = () => new Promise(resolve => setTimeout(resolve, 30));

describe('findeSignaturFelder', () => {
  it('trennt Datum (nurBeiSignatur) und Name (Schlüssel unterschriftsname[N])', () => {
    const felder = {
      kopf: feld(),
      unterschriftsdatum: feld({ nurBeiSignatur: true }),
      unterschriftsname2: feld({ nurBeiSignatur: true }),
    };
    const { datum, name } = findeSignaturFelder(felder);
    expect(datum?.[0]).toBe('unterschriftsdatum');
    expect(name?.[0]).toBe('unterschriftsname2');
  });

  it('ein Namensfeld allein wird nicht als Datum gelesen', () => {
    const { datum, name } = findeSignaturFelder({ unterschriftsname: feld({ nurBeiSignatur: true }) });
    expect(datum).toBeUndefined();
    expect(name?.[0]).toBe('unterschriftsname');
  });

  it('ohne beide Felder: nichts', () => {
    expect(findeSignaturFelder({ kopf: feld() })).toEqual({ datum: undefined, name: undefined });
  });
});

function rendere(seite: SeitenDef, onSeiteChange = vi.fn(), onArm = vi.fn()) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  render(
    <FeldPanel
      formular="ewt"
      seite={seite}
      onSeiteChange={onSeiteChange}
      tabellen={{}}
      onTabellenChange={() => undefined}
      armed={null}
      onArm={onArm}
      vorschau={{ daten: {} as Daten, kontext: {} as never }}
      onSonderzeileUmbenannt={() => undefined}
      onSonderzeileGeloescht={() => undefined}
      onTabelleGeloescht={() => undefined}
    />,
    container,
  );
  return { container, onSeiteChange, onArm };
}

const knopf = (container: HTMLElement, text: string) =>
  [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === text);

describe('FeldPanel: Name unter der Unterschrift', () => {
  it('legt das Namensfeld nurBeiSignatur mit Vorname/Nachname-Text an und schaltet es scharf', async () => {
    document.body.innerHTML = '';
    const { container, onSeiteChange, onArm } = rendere({ felder: {} } as SeitenDef);
    await takt();

    knopf(container, '+ Name hinzufügen')!.click();

    const seite = onSeiteChange.mock.calls[0]![0] as SeitenDef;
    expect(seite.felder.unterschriftsname).toMatchObject({
      nurBeiSignatur: true,
      text: '{VorgabenU.Pers.Vorname} {VorgabenU.Pers.Nachname}',
    });
    expect(onArm).toHaveBeenCalledWith({ bereich: 'feld', key: 'unterschriftsname' });
  });

  it('Datum und Name bestehen nebeneinander; vorhandenes Feld zeigt Löschen statt Hinzufügen', async () => {
    document.body.innerHTML = '';
    const { container, onSeiteChange } = rendere({
      felder: {
        unterschriftsdatum: feld({ nurBeiSignatur: true, berechnet: { op: 'letztesDatum', ueber: '$alle' } }),
        unterschriftsname: feld({ nurBeiSignatur: true, text: 'Max' }),
      },
    } as unknown as SeitenDef);
    await takt();

    expect(knopf(container, '+ Name hinzufügen')).toBeUndefined();
    expect(knopf(container, '+ Datum hinzufügen')).toBeUndefined();

    const loeschen = [...container.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Löschen');
    expect(loeschen).toHaveLength(2);
    // Das Namensfeld ist der zweite Löschen-Knopf (Signatur-Fläche ohne Fläche hat keinen).
    loeschen[1]!.click();
    const seite = onSeiteChange.mock.calls[0]![0] as SeitenDef;
    expect(Object.keys(seite.felder)).toEqual(['unterschriftsdatum']);
  });
});
