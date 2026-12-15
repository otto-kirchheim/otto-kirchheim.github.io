import { describe, expect, it } from 'bun:test';

import type { IVorgabenU } from '@/shared/types';
import { suggestNextEntgeltgruppe } from '@/features/ea/ui/createAddModalEA';

function createVorgabenU(entgeltgruppe?: string): IVorgabenU {
  return {
    Pers: { Entgeltgruppe: entgeltgruppe } as IVorgabenU['Pers'],
  } as IVorgabenU;
}

describe('suggestNextEntgeltgruppe', () => {
  it.each([
    ['104', '103'],
    ['101', ''],
    ['207', '206'],
    ['208', '207'],
    ['288', '207'],
    ['277', '206'],
    ['305', '304'],
    ['355', '304'],
    ['508', '507'],
    ['588', '507'],
    ['443', '442'],
    ['442', ''],
    ['A8', ''],
    ['EG 5', ''],
    ['999', ''],
  ])('Basis %s liefert Vorschlag "%s"', (basis, erwartet) => {
    expect(suggestNextEntgeltgruppe(createVorgabenU(basis))).toBe(erwartet);
  });

  it('liefert leeren String, wenn keine Basis-Entgeltgruppe gepflegt ist', () => {
    expect(suggestNextEntgeltgruppe(createVorgabenU(undefined))).toBe('');
  });
});
