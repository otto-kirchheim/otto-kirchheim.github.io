import { beforeEach, describe, expect, it } from 'bun:test';

import { createAddModalBereitschaftsZeit } from '@/features/ber/ui';
import { getBereitschaftRuntimeOverrides } from '@/features/ber/model/bereitschaftRuntimeOverrides';
import Storage from '@/shared/lib/storage/Storage';
import { VorgabenUMock } from '@test/mockData';
import { setzeWert } from '@test/reactRender';

const warte = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));
const feld = (id: string): HTMLInputElement => document.querySelector<HTMLInputElement>(`#${id}`)!;
const block = (id: string): HTMLElement => document.querySelector<HTMLElement>(`#${id}`)!;
const wert = (...ids: string[]): string[] => ids.map(id => feld(id).value);

async function waehle(id: string, neu: string): Promise<void> {
  const ziel = document.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
  setzeWert(ziel, neu);
  ziel.dispatchEvent(new Event('change', { bubbles: true }));
  await warte();
}

async function klick(id: string): Promise<void> {
  feld(id).click();
  await warte();
}

/** Oeffnet den Dialog und setzt ein festes Startdatum (Mittwoch), damit nichts vom heutigen Tag abhaengt. */
async function oeffne(): Promise<void> {
  createAddModalBereitschaftsZeit();
  await warte();
  await waehle('bA', '2023-04-12');
}

beforeEach(() => {
  const vorgaben = structuredClone(VorgabenUMock);
  vorgaben.Arbeitszeit.spaet!.aktiv = true;
  vorgaben.Arbeitszeit.sonder.aktiv = true;
  vorgaben.Arbeitszeit.frueh.overrides = { 5: { beginn: '06:00', ende: '13:00', pause: 0 } };

  Storage.clear();
  Storage.set('VorgabenU', vorgaben);
  Storage.set('Monat', 4);
  Storage.set('Jahr', 2023);
  document.body.innerHTML = '<div class="modal" id="modal" tabindex="-1"></div><table id="tableBZ"></table>';
});

describe('createAddModalBereitschaftsZeit: abgeleitete Felder', () => {
  it('leitet Ende, Uhrzeiten und die Nächte der Vorgabe (So–Mi) aus dem Startdatum ab', async () => {
    await oeffne();

    expect(wert('bA', 'bAT', 'bE', 'bET')).toEqual(['2023-04-12', '15:45', '2023-04-19', '07:00']);
    expect(wert('nA', 'nAT', 'nE', 'nET')).toEqual(['2023-04-16', '19:45', '2023-04-19', '06:15']);
  });

  it('nimmt für den Beginn die abweichende Arbeitszeit des Wochentags', async () => {
    await oeffne();
    await waehle('bA', '2023-04-14'); // Freitag endet die Frühschicht um 13:00.

    expect(wert('bAT')).toEqual(['13:00']);
  });

  it('wendet eine andere Vorgabe an und blendet deren Nachtschicht aus', async () => {
    await oeffne();
    expect(feld('nacht').checked).toBe(true);

    await waehle('vorgabeB', '2');

    expect(feld('nacht').checked).toBe(false);
    expect(block('nachtschicht').style.display).toBe('none');
  });

  it('blendet die Nachtschicht mit ihrem Schalter aus und wieder ein', async () => {
    await oeffne();

    await klick('nacht');
    expect(block('nachtschicht').style.display).toBe('none');

    await klick('nacht');
    expect(block('nachtschicht').style.display).toBe('');
  });

  it('beginnt mit Spätschicht erst nach deren Ende', async () => {
    await oeffne();
    expect(block('spaetschicht').style.display).toBe('none');

    await klick('spaet');

    expect(block('spaetschicht').style.display).toBe('');
    expect(wert('spaetAT', 'spaetET', 'bAT')).toEqual(['14:00', '22:00', '22:00']);
  });

  it('zeigt den Sonderschicht-Zeitraum nur bei aktivem Schalter', async () => {
    await oeffne();
    expect(block('sonderschicht').style.display).toBe('none');

    await klick('sonder');
    expect(block('sonderschicht').style.display).toBe('');

    await klick('sonder');
    expect(block('sonderschicht').style.display).toBe('none');
  });

  it('gibt im Handbetrieb die Felder frei und behält dann das eigene Ende', async () => {
    await oeffne();
    expect(feld('bE').disabled).toBe(true);

    await klick('eigen');
    expect(['bAT', 'bE', 'bET', 'nA', 'nE'].map(id => feld(id).disabled)).toEqual([false, false, false, false, false]);

    await waehle('bE', '2023-04-21'); // Freitag: die Ende-Zeit folgt dem abweichenden Frühschichtbeginn.
    expect(wert('bE', 'bET')).toEqual(['2023-04-21', '06:00']);

    await klick('eigen');
    expect(feld('bE').disabled).toBe(true);
    expect(wert('bE')).toEqual(['2023-04-19']);
  });

  it('merkt sich eine eigene Sonderschichtzeit nur, solange der Abschnitt offen ist', async () => {
    await oeffne();
    await klick('sonder');
    await klick('azOverride');

    await waehle('sonderOverrideBeginn', '21:00');
    expect(getBereitschaftRuntimeOverrides()?.sonderOverride).toEqual({
      aktiv: true,
      beginn: '21:00',
      ende: '07:00',
      pause: 20,
    });

    await klick('azOverride');
    expect(getBereitschaftRuntimeOverrides()).toBeUndefined();
  });
});
