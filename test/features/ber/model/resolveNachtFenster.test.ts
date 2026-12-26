import { beforeEach, describe, expect, it } from 'bun:test';

import calculateBereitschaftsZeiten from '@/features/ber/model/calculateBereitschaftsZeiten';
import { B_WECHSEL_ZEIT } from '@/features/ber/model/constants';
import { resolveNachtDaten, resolveNachtZeiten } from '@/features/ber/model/resolveNachtFenster';
import updateBereitschaftsDatum from '@/features/ber/model/updateBereitschaftsDatum';
import dayjs from '@/shared/lib/date/configDayjs';
import Storage from '@/shared/lib/storage/Storage';
import type { IVorgabenUvorgabenB } from '@/types';
import { VorgabenUMock } from '@test/mockData';

/** Mittwoch; die ISO-Woche endet am Sonntag, 16.04. */
const start = dayjs('2023-04-12');
const vorgabe = (
  beginnN: { tag: number; Nwoche?: boolean },
  endeN = { tag: 3, Nwoche: true },
): IVorgabenUvorgabenB => ({
  Name: 'Test',
  beginnB: { tag: 3 },
  endeB: { tag: 3, Nwoche: true },
  nacht: true,
  beginnN: { Nwoche: false, ...beginnN },
  endeN,
});
const tage = ({ anfang, ende }: ReturnType<typeof resolveNachtDaten>): string[] => [
  anfang.format('DD.MM.'),
  ende.format('DD.MM.'),
];
const nachtOverrides = () => {
  const az = structuredClone(VorgabenUMock.Arbeitszeit);
  az.nacht!.overrides = { 7: { beginn: '22:00' }, 1: { ende: '05:00' } };
  return az;
};

describe('resolveNachtDaten', () => {
  it.each([0, 7])('legt den Nachtbeginn am Sonntag (tag %i) trotz Folgewoche in die erste Woche', tag => {
    expect(tage(resolveNachtDaten(vorgabe({ tag, Nwoche: true }), start))).toEqual(['16.04.', '19.04.']);
  });

  it('verschiebt andere Wochentage mit Folgewoche um sieben Tage', () => {
    expect(tage(resolveNachtDaten(vorgabe({ tag: 1, Nwoche: true }), start))).toEqual(['17.04.', '19.04.']);
  });

  it('beginnt nicht vor einem spaeter gewaehlten Startdatum', () => {
    const sonntag = dayjs('2023-04-16');

    expect(tage(resolveNachtDaten(vorgabe({ tag: 6 }), sonntag))).toEqual(['16.04.', '19.04.']);
  });
});

describe('resolveNachtZeiten', () => {
  const [anfang, ende] = [dayjs('2023-04-16'), dayjs('2023-04-18')];

  it('nimmt den Beginn der ersten und das Ende der letzten Nacht', () => {
    const az = structuredClone(VorgabenUMock.Arbeitszeit);
    az.nacht!.overrides = { 7: { beginn: '22:00' }, 1: { ende: '05:00' } };
    // Letzte Nacht beginnt Montag (17.04.) und endet am Dienstag.
    expect(resolveNachtZeiten(az, undefined, anfang, ende)).toEqual({ beginn: '22:00', ende: '05:00' });
  });

  it('nimmt ohne aktive Nacht die Wechselzeit', () => {
    const az = structuredClone(VorgabenUMock.Arbeitszeit);
    az.nacht!.aktiv = false;

    expect(resolveNachtZeiten(az, undefined, anfang, ende)).toEqual({ beginn: B_WECHSEL_ZEIT, ende: B_WECHSEL_ZEIT });
  });
});

describe('Nacht-Fenster im Dialog und in der Berechnung', () => {
  beforeEach(() => {
    Storage.clear();
    Storage.set('VorgabenU', { ...VorgabenUMock, Arbeitszeit: nachtOverrides() });
  });

  it('behaelt im Handbetrieb die eingetragenen Nacht-Tage', () => {
    document.body.innerHTML = `
      <div id="root">
        <input id="eigen" type="checkbox" checked />
        <input id="bE" value="2023-04-19" /><input id="bET" />
        <input id="nA" value="2023-04-17" /><input id="nAT" />
        <input id="nE" value="2023-04-18" /><input id="nET" />
      </div>`;
    const root = document.querySelector<HTMLDivElement>('#root')!;
    const wert = (id: string) => root.querySelector<HTMLInputElement>(`#${id}`)!.value;

    updateBereitschaftsDatum(root, vorgabe({ tag: 7, Nwoche: true }), start);

    expect([wert('nA'), wert('nE')]).toEqual(['2023-04-17', '2023-04-18']);
    expect([wert('nAT'), wert('nET')]).toEqual(['19:45', '05:00']);
  });

  it('rechnet jede Nacht mit den Zeiten ihres Wochentags', () => {
    const daten = calculateBereitschaftsZeiten(
      dayjs('2023-04-14T13:00'),
      dayjs('2023-04-19T07:00'),
      dayjs('2023-04-16T22:00'),
      dayjs('2023-04-19T06:15'),
      true,
      false,
      false,
      undefined,
      [],
    );
    if (!daten) throw new Error('keine Zeiträume');
    const zeiten = daten.flatMap(z => [z.Beginn, z.Ende]).map(z => dayjs(z).format('dd HH:mm'));

    expect(zeiten).toContain('So 22:00'); // Sonntagnacht beginnt spaeter
    expect(zeiten).toContain('Di 15:00'); // Montagnacht endet 05:00, danach 10 h Ruhezeit
    expect(zeiten).not.toContain('Di 05:00');
    expect(zeiten).toContain('Mo 19:45'); // uebrige Naechte: Standardzeit
  });
});
