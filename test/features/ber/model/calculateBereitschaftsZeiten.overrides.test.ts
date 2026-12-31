import '@test/setupBun';
import { beforeEach, describe, expect, it } from 'bun:test';

import type { IDatenBZ, IVorgabenU } from '@/shared/types';
import calculateBereitschaftsZeiten from '@/features/ber/model/calculateBereitschaftsZeiten';
import Storage from '@/shared/lib/storage/Storage';
import dayjs from '@/shared/lib/date/configDayjs';

function setVorgabenU(): void {
  Storage.set('VorgabenU', {
    Arbeitszeit: {
      frueh: { aktiv: true, default: { beginn: '07:00', ende: '15:45', pause: 30 } },
      spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
      nacht: { aktiv: false, default: { beginn: '19:45', ende: '06:15', pause: 45 } },
      sonder: { aktiv: true, beginn: '20:15', ende: '07:00', pause: 20 },
      fahrzeit: '00:00',
    },
    Pers: { Bundesland: 'HE' },
  } as unknown as IVorgabenU);
}

// Di 2026-03-03 + Mi 2026-03-04 (beide Arbeitstage in HE), Fenster 06:00 Di → 17:00 Mi.
const anfang = dayjs('2026-03-03T06:00:00');
const ende = dayjs('2026-03-04T17:00:00');

function beginnZeiten(daten: IDatenBZ[]): string[] {
  return daten.map(d => dayjs(d.Beginn).format('HH:mm'));
}

describe('calculateBereitschaftsZeiten – schichtenOverrides werden genutzt', () => {
  beforeEach(() => {
    localStorage.clear();
    setVorgabenU();
  });

  it('verschiebt das Bereitschaftsfenster, wenn ein Früh-Override (Di Ende 16:30) gesetzt ist', () => {
    const ohne = calculateBereitschaftsZeiten(anfang, ende, ende, ende, false, false, false, []);
    const mit = calculateBereitschaftsZeiten(anfang, ende, ende, ende, false, false, false, [], {
      frueh: { overrides: { 2: { ende: '16:30' } } },
    });

    expect(ohne).not.toBe(false);
    expect(mit).not.toBe(false);
    if (!ohne || !mit) throw new Error('Berechnung lieferte false');

    const zeitenOhne = beginnZeiten(ohne);
    const zeitenMit = beginnZeiten(mit);

    // Ohne Override endet die Frühschicht am Di um 15:45 → Bereitschaft beginnt dort.
    expect(zeitenOhne).toContain('15:45');
    expect(zeitenOhne).not.toContain('16:30');

    // Mit Override endet die Frühschicht am Di um 16:30 → das Fenster beginnt entsprechend später.
    expect(zeitenMit).toContain('16:30');
  });

  it('nutzt einen per-Wochentag-Nacht-Override (Ende + Pause) je Wochentag in getNachtSchichten', () => {
    Storage.set('VorgabenU', {
      Arbeitszeit: {
        frueh: { aktiv: true, default: { beginn: '07:00', ende: '15:45', pause: 30 } },
        spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
        nacht: { aktiv: true, default: { beginn: '19:45', ende: '06:15', pause: 45 } },
        sonder: { aktiv: false, beginn: '20:15', ende: '07:00', pause: 20 },
        fahrzeit: '00:00',
      },
      Pers: { Bundesland: 'HE' },
    } as unknown as IVorgabenU);

    // Eine einzelne Mo-Nacht (Mo 19:45 → Di 06:15); Override für Mo (isoWeekday 1): Ende 05:00, Pause 60.
    const bAnf = dayjs('2026-03-02T06:00:00');
    const bEnd = dayjs('2026-03-03T17:00:00');
    const nAnf = dayjs('2026-03-02T19:45:00');
    const nEnd = dayjs('2026-03-03T06:15:00');

    const ohne = calculateBereitschaftsZeiten(bAnf, bEnd, nAnf, nEnd, true, false, false, []);
    const mit = calculateBereitschaftsZeiten(bAnf, bEnd, nAnf, nEnd, true, false, false, [], {
      nacht: { overrides: { 1: { ende: '05:00', pause: 60 } } },
    });

    expect(ohne).not.toBe(false);
    expect(mit).not.toBe(false);
    if (!ohne || !mit) throw new Error('Berechnung lieferte false');

    // Ohne Override endet die Nacht 06:15 → Bereitschaft beginnt dort.
    expect(beginnZeiten(ohne)).toContain('06:15');

    // Mit Override endet die Nacht 05:00 → 10 h Ruhezeit, Bereitschaft ab 15:00 mit der Pause-Vorgabe 60.
    expect(beginnZeiten(mit)).not.toContain('05:00');
    const mitRow = mit.find(r => dayjs(r.Beginn).format('YYYY-MM-DD HH:mm') === '2026-03-03 15:00');
    expect(mitRow?.Pause).toBe(60);
  });

  it('default-Nacht-Override gilt für alle Nächte der Spanne – inkl. der Nacht, die am Endtag endet', () => {
    Storage.set('VorgabenU', {
      Arbeitszeit: {
        frueh: { aktiv: true, default: { beginn: '07:00', ende: '15:45', pause: 30 } },
        spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
        nacht: {
          aktiv: true,
          default: { beginn: '19:45', ende: '06:15', pause: 45 },
          regelarbeitstage: [7, 1, 2, 3],
        },
        sonder: { aktiv: false, beginn: '20:15', ende: '07:00', pause: 20 },
        fahrzeit: '00:00',
      },
      Pers: { Bundesland: 'HE' },
    } as unknown as IVorgabenU);

    // Spanne So → Do: Nächte So, Mo, Di, Mi; die Mi-Nacht endet am Do (Endtag).
    const bAnf = dayjs('2026-03-01T06:00:00');
    const bEnd = dayjs('2026-03-05T17:00:00');
    const nAnf = dayjs('2026-03-01T19:45:00');
    const nEnd = dayjs('2026-03-05T06:15:00');

    const mit = calculateBereitschaftsZeiten(bAnf, bEnd, nAnf, nEnd, true, false, false, [], {
      nacht: { default: { beginn: '19:45', ende: '05:00', pause: 45 } },
    });

    expect(mit).not.toBe(false);
    if (!mit) throw new Error('Berechnung lieferte false');

    const zeiten = mit.map(r => dayjs(r.Beginn).format('YYYY-MM-DD HH:mm'));
    // Die am Do endende Nacht (= Mi-Nacht) endet 05:00 → Bereitschaft nach 10 h Ruhezeit; keine Nacht endet 06:15.
    expect(zeiten).toContain('2026-03-05 15:00');
    expect(beginnZeiten(mit)).not.toContain('05:00');
    expect(beginnZeiten(mit)).not.toContain('06:15');
  });

  it('Ruhezeit nach abweichendem Nachtende am Wochenende: Bereitschaft erst ab So 15:00', () => {
    Storage.set('VorgabenU', {
      Arbeitszeit: {
        frueh: { aktiv: true, default: { beginn: '07:00', ende: '15:45', pause: 30 } },
        spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
        nacht: {
          aktiv: true,
          default: { beginn: '19:45', ende: '06:15', pause: 45 },
          regelarbeitstage: [1, 2, 3, 4, 5, 6, 7],
        },
        sonder: { aktiv: false, beginn: '20:15', ende: '07:00', pause: 20 },
        fahrzeit: '00:00',
      },
      Pers: { Bundesland: 'HE' },
    } as unknown as IVorgabenU);

    // Nächte Fr, Sa, So (2026-03-06 bis 2026-03-09); die Sa-Nacht endet abweichend So 05:00.
    const result = calculateBereitschaftsZeiten(
      dayjs('2026-03-06T16:00:00'),
      dayjs('2026-03-09T17:00:00'),
      dayjs('2026-03-06T19:45:00'),
      dayjs('2026-03-09T06:15:00'),
      true,
      false,
      false,
      [],
      { nacht: { overrides: { 6: { ende: '05:00' } } } },
    );

    if (!result) throw new Error('Berechnung lieferte false');
    const zeiten = result.map(r => dayjs(r.Beginn).format('YYYY-MM-DD HH:mm'));
    expect(zeiten).toContain('2026-03-08 15:00');
    expect(zeiten.filter(z => z >= '2026-03-08 05:00' && z < '2026-03-08 15:00')).toEqual([]);
  });

  it('abweichendes Nachtende wirkt wie dieselbe Zeit als Standard (mehrere Werktagsnächte)', () => {
    const vorgaben = (ende: string): void => {
      Storage.set('VorgabenU', {
        Arbeitszeit: {
          frueh: { aktiv: true, default: { beginn: '07:00', ende: '15:45', pause: 30 } },
          spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
          nacht: { aktiv: true, default: { beginn: '19:45', ende, pause: 45 }, regelarbeitstage: [1, 2, 3, 4] },
          sonder: { aktiv: false, beginn: '20:15', ende: '07:00', pause: 20 },
          fahrzeit: '00:00',
        },
        Pers: { Bundesland: 'HE' },
      } as unknown as IVorgabenU);
    };
    const bAnf = dayjs('2026-03-02T06:00:00');
    const bEnd = dayjs('2026-03-06T17:00:00');
    const nAnf = dayjs('2026-03-02T19:45:00');

    vorgaben('05:00');
    const alsStandard = calculateBereitschaftsZeiten(
      bAnf,
      bEnd,
      nAnf,
      dayjs('2026-03-06T05:00:00'),
      true,
      false,
      false,
      [],
    );
    vorgaben('06:15');
    const alsOverride = calculateBereitschaftsZeiten(
      bAnf,
      bEnd,
      nAnf,
      dayjs('2026-03-06T06:15:00'),
      true,
      false,
      false,
      [],
      { nacht: { default: { beginn: '19:45', ende: '05:00', pause: 45 } } },
    );

    expect(alsStandard).not.toBe(false);
    expect(alsOverride).toEqual(alsStandard);
  });

  it('berücksichtigt Sonderschicht-Zeiten nur im gewählten Zeitraum', () => {
    Storage.set('VorgabenU', {
      Arbeitszeit: {
        frueh: { aktiv: true, default: { beginn: '07:00', ende: '15:45', pause: 30 } },
        spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
        nacht: { aktiv: false, default: { beginn: '19:45', ende: '06:15', pause: 45 } },
        sonder: { aktiv: true, beginn: '20:15', ende: '07:00', pause: 20 },
        fahrzeit: '00:00',
      },
      Pers: { Bundesland: 'HE' },
    } as unknown as IVorgabenU);

    const bAnf = dayjs('2026-03-03T06:00:00');
    const bEnd = dayjs('2026-03-05T07:00:00');

    const result = calculateBereitschaftsZeiten(
      bAnf,
      bEnd,
      bEnd,
      bEnd,
      false,
      false,
      true,
      {
        von: dayjs('2026-03-04T00:00:00'),
        bis: dayjs('2026-03-04T23:59:59'),
      },
      [],
    );

    expect(result).not.toBe(false);
    if (!result) throw new Error('Berechnung lieferte false');

    // Bis 20:15 am Folgetag, an 08:00 geschnitten.
    expect(alsText(result)).toContain('03.03. 15:45-04.03. 08:00 (30)');
    expect(alsText(result)).toContain('04.03. 08:00-04.03. 20:15 (0)');
    expect(result.some(r => dayjs(r.Beginn).format('YYYY-MM-DD HH:mm') === '2026-03-05 07:00' && r.Pause === 20)).toBe(
      true,
    );
  });
});

function alsText(daten: IDatenBZ[]): string[] {
  const f = (zeit: string | Date) => dayjs(zeit).format('DD.MM. HH:mm');
  return daten.map(d => `${f(d.Beginn)}-${f(d.Ende)} (${d.Pause})`);
}

describe('calculateBereitschaftsZeiten – interne Zeitraum-Zusammenführung (vorhandenCheck)', () => {
  beforeEach(() => {
    localStorage.clear();
    setVorgabenU();
  });

  it('ersetzt die erste Schicht durch einen Marker, wenn bereitschaftsAnfang zwischen Schicht 1 und 2 liegt', () => {
    // bereitschaftsAnfang (16:30 Di) liegt NACH dem Frueh-Ende (15:45), aber vor der nächsten Schicht (Mi 07:00) –
    // die erste generierte Schicht (Di Frueh) wird daher durch einen Nullzeit-Marker bei 16:30 ersetzt.
    const anfangSpaeter = dayjs('2026-03-03T16:30:00');
    const endeSpaeter = dayjs('2026-03-04T17:00:00');

    const result = calculateBereitschaftsZeiten(
      anfangSpaeter,
      endeSpaeter,
      endeSpaeter,
      endeSpaeter,
      false,
      false,
      false,
      [],
    );

    expect(result).not.toBe(false);
    if (!result) throw new Error('Berechnung lieferte false');
    expect(dayjs(result[0].Beginn).format('YYYY-MM-DD HH:mm')).toBe('2026-03-03 16:30');
    expect(result.some(r => dayjs(r.Beginn).format('HH:mm') === '07:00')).toBe(false);
  });

  it('überschreibt einen bestehenden Zeitraum, der vollständig innerhalb der neuen Bereitschaft liegt', () => {
    const row: IDatenBZ = { Beginn: '2026-03-03T18:00:00', Ende: '2026-03-03T20:00:00', Pause: 15 };

    const result = calculateBereitschaftsZeiten(anfang, ende, ende, ende, false, false, false, [row]);

    expect(result).not.toBe(false);
    if (!result) throw new Error('Berechnung lieferte false');

    const modified = result.find(r => dayjs(r.Beginn).format('YYYY-MM-DD HH:mm') === '2026-03-03 15:45');
    expect(modified).toBeDefined();
    expect(dayjs(modified?.Ende).format('YYYY-MM-DD HH:mm')).toBe('2026-03-04 07:00');
    // Pause bleibt vom bestehenden Zeitraum unverändert – nur Beginn/Ende werden überschrieben.
    expect(modified?.Pause).toBe(15);
  });

  it('schneidet an 08:00, wenn die nächste Schicht erst danach beginnt', () => {
    Storage.set('VorgabenU', {
      Arbeitszeit: {
        frueh: { aktiv: true, default: { beginn: '09:00', ende: '15:45', pause: 30 } },
        spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
        nacht: { aktiv: false, default: { beginn: '19:45', ende: '06:15', pause: 45 } },
        sonder: { aktiv: false, beginn: '20:15', ende: '07:00', pause: 20 },
        fahrzeit: '00:00',
      },
      Pers: { Bundesland: 'HE' },
    } as unknown as IVorgabenU);
    const row: IDatenBZ = { Beginn: '2026-03-03T14:00:00', Ende: '2026-03-03T16:30:00', Pause: 20 };

    const result = calculateBereitschaftsZeiten(anfang, ende, ende, ende, false, false, false, [row]);

    if (!result) throw new Error('Berechnung lieferte false');
    expect(alsText(result)).toContain('03.03. 14:00-04.03. 08:00 (20)');
    expect(alsText(result)).toContain('04.03. 08:00-04.03. 09:00 (0)');
  });

  it.each([
    ['14:00–20:00', '2026-03-03T14:00:00', '2026-03-03T20:00:00', '03.03. 14:00-04.03. 07:00 (5)'],
    ['08:00–18:00', '2026-03-03T08:00:00', '2026-03-03T18:00:00', '03.03. 08:00-04.03. 07:00 (5)'],
  ])('verlängert %s, ohne einen ungültigen Zeitraum zu erzeugen', (_name, Beginn, Ende, erwartet) => {
    const result = calculateBereitschaftsZeiten(anfang, ende, ende, ende, false, false, false, [
      { Beginn, Ende, Pause: 5 },
    ]);

    if (!result) throw new Error('Berechnung lieferte false');
    expect(alsText(result)).toContain(erwartet);
    expect(result.every(d => dayjs(d.Ende).isAfter(d.Beginn))).toBe(true);
  });

  it('lässt die Pause beim ersten Teil und ändert beim zweiten Lauf nichts', () => {
    Storage.set('VorgabenU', {
      Arbeitszeit: {
        frueh: { aktiv: true, default: { beginn: '09:00', ende: '07:45', pause: 30 } },
        spaet: { aktiv: false, default: { beginn: '14:00', ende: '22:00', pause: 30 } },
        nacht: { aktiv: false, default: { beginn: '19:45', ende: '06:15', pause: 45 } },
        sonder: { aktiv: false, beginn: '20:15', ende: '07:00', pause: 20 },
        fahrzeit: '00:00',
      },
      Pers: { Bundesland: 'HE' },
    } as unknown as IVorgabenU);

    const result = calculateBereitschaftsZeiten(anfang, ende, ende, ende, false, false, false, []);

    if (!result) throw new Error('Berechnung lieferte false');
    expect(alsText(result)).toContain('04.03. 07:45-04.03. 08:00 (30)');
    expect(alsText(result)).toContain('04.03. 08:00-04.03. 09:00 (0)');
    expect(calculateBereitschaftsZeiten(anfang, ende, ende, ende, false, false, false, result)).toBe(false);
  });

  it('schneidet auch einen vorhandenen Zeitraum, der beim Verlängern über 08:00 reicht', () => {
    const row: IDatenBZ = { Beginn: '2026-03-04T06:00:00', Ende: '2026-03-04T10:00:00', Pause: 40 };

    const result = calculateBereitschaftsZeiten(anfang, ende, ende, ende, false, false, false, [row]);

    if (!result) throw new Error('Berechnung lieferte false');
    expect(alsText(result)).toContain('03.03. 15:45-04.03. 08:00 (40)');
    expect(alsText(result)).toContain('04.03. 08:00-04.03. 10:00 (0)');
  });

  it('verlängert einen überlappenden Zeitraum einfach, wenn das neue Ende vor dem nächsten Wechsel liegt', () => {
    const row: IDatenBZ = { Beginn: '2026-03-03T14:00:00', Ende: '2026-03-04T05:00:00', Pause: 25 };

    const result = calculateBereitschaftsZeiten(anfang, ende, ende, ende, false, false, false, [row]);

    expect(result).not.toBe(false);
    if (!result) throw new Error('Berechnung lieferte false');

    const extended = result.find(r => r.Pause === 25);
    expect(extended).toBeDefined();
    expect(dayjs(extended?.Beginn).format('YYYY-MM-DD HH:mm')).toBe('2026-03-03 14:00');
    expect(dayjs(extended?.Ende).format('YYYY-MM-DD HH:mm')).toBe('2026-03-04 07:00');
  });

  it('verschiebt den Beginn eines überlappenden Zeitraums einfach, wenn kein Wechsel dazwischen liegt', () => {
    const row: IDatenBZ = { Beginn: '2026-03-03T20:00:00', Ende: '2026-03-04T07:30:00', Pause: 50 };

    const result = calculateBereitschaftsZeiten(anfang, ende, ende, ende, false, false, false, [row]);

    expect(result).not.toBe(false);
    if (!result) throw new Error('Berechnung lieferte false');

    const extended = result.find(r => r.Pause === 50);
    expect(extended).toBeDefined();
    expect(dayjs(extended?.Beginn).format('YYYY-MM-DD HH:mm')).toBe('2026-03-03 15:45');
    expect(dayjs(extended?.Ende).format('YYYY-MM-DD HH:mm')).toBe('2026-03-04 07:30');
  });

  it('splittet einen Zeitraum an der Monatsgrenze, wenn kein bestehender Zeitraum überlappt', () => {
    // Sa 2026-01-31 → So 2026-02-01, komplett arbeitsfreies Wochenende: die generierten Wechselzeitraum-Marker
    // erzeugen einen Übergang Sa 08:00 → So 08:00, der die Monatsgrenze (01.02.) überspannt und dort gesplittet wird.
    const anfangWE = dayjs('2026-01-31T00:00:00');
    const endeWE = dayjs('2026-02-01T23:59:59');

    const result = calculateBereitschaftsZeiten(anfangWE, endeWE, endeWE, endeWE, false, false, false, []);

    expect(result).not.toBe(false);
    if (!result) throw new Error('Berechnung lieferte false');

    expect(result.some(r => dayjs(r.Ende).format('YYYY-MM-DD HH:mm') === '2026-02-01 00:00')).toBe(true);
    expect(result.some(r => dayjs(r.Beginn).format('YYYY-MM-DD HH:mm') === '2026-02-01 00:00')).toBe(true);
  });
});
