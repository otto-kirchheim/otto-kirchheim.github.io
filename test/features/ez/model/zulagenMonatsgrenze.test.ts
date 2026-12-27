import { describe, expect, it } from 'bun:test';

import { validateZulagenMonatsgrenze } from '@/features/ez/model/nebengeldZulagen';
import { ZULAGEN_CATALOG, ZulageCategory } from '@/shared/lib/zulagen/zulagenCatalog';
import type { IDatenN } from '@/types';

const codes = ZULAGEN_CATALOG.filter(item => item.category === ZulageCategory.Erschwerniszulage).map(item => item.code);
const [c1, c2, c3, c4, c5, c6, c7, c8, c9] = codes;

function eintrag(Tag: string, ...zulagen: string[]): IDatenN {
  return { Tag, Beginn: '08:00', Ende: '16:00', Auftragsnummer: 'A', Zulagen: zulagen.map(Typ => ({ Typ, Wert: 60 })) };
}

function zeile(Tag: string, zulagen: string[], _state = 'unchanged') {
  return { _state, cells: eintrag(Tag, ...zulagen) };
}

const sieben = [c1, c2, c3, c4, c5, c6, c7];

describe('validateZulagenMonatsgrenze', () => {
  it('lehnt beim Anlegen die 8. Erschwerniszulage ab und nennt die 7 benutzten', () => {
    const fehler = validateZulagenMonatsgrenze([zeile('01.03.2026', sieben)], eintrag('02.03.2026', c8));

    expect(fehler).toHaveLength(1);
    expect(fehler[0]).toContain('höchstens 7');
    for (const code of sieben) expect(fehler[0]).toContain(code);
    expect(fehler[0]).not.toContain(c8);
  });

  it('erlaubt die 7. und jede schon benutzte', () => {
    const rows = [zeile('01.03.2026', sieben.slice(0, 6))];
    expect(validateZulagenMonatsgrenze(rows, eintrag('02.03.2026', c7))).toEqual([]);
    expect(validateZulagenMonatsgrenze([zeile('01.03.2026', sieben)], eintrag('02.03.2026', c1, c7))).toEqual([]);
  });

  it('zählt gelöschte Zeilen und andere Monate (auch gleicher Monat im Vorjahr) nicht', () => {
    const rows = [zeile('01.03.2026', sieben, 'deleted'), zeile('28.02.2026', sieben), zeile('01.03.2025', sieben)];
    expect(validateZulagenMonatsgrenze(rows, eintrag('02.03.2026', c8))).toEqual([]);
  });

  it('lehnt beim Bearbeiten eine zusätzliche 8. ab, erlaubt aber den Tausch', () => {
    const bearbeitet = zeile('02.03.2026', [c7]);
    const rows = [zeile('01.03.2026', sieben.slice(0, 6)), bearbeitet];

    const fehler = validateZulagenMonatsgrenze(rows, eintrag('02.03.2026', c7, c8), bearbeitet);
    expect(fehler).toHaveLength(1);
    for (const code of sieben) expect(fehler[0]).toContain(code);
    expect(fehler[0]).not.toContain(c8);
    expect(validateZulagenMonatsgrenze(rows, eintrag('02.03.2026', c8), bearbeitet)).toEqual([]);
  });

  it('lässt einen Monat, der schon darüber liegt, bearbeitbar', () => {
    const bearbeitet = zeile('02.03.2026', [c8]);
    const rows = [zeile('01.03.2026', sieben), bearbeitet];

    expect(validateZulagenMonatsgrenze(rows, eintrag('02.03.2026', c8), bearbeitet)).toEqual([]);
    expect(validateZulagenMonatsgrenze(rows, eintrag('02.03.2026', c1), bearbeitet)).toEqual([]);
    expect(validateZulagenMonatsgrenze(rows, eintrag('02.03.2026', c8, c9), bearbeitet)).toHaveLength(1);
  });
});
