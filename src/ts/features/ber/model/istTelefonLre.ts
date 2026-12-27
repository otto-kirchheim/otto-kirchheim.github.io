import { LreType } from '@otto-kirchheim/nebengeld-shared';

/**
 * LRE 3 ist ein Telefonanruf (Erledigung am selbstgewählten Ort): ohne Fahrt, also ohne Privat-km.
 *
 * @param lre - LRE-Wert eines Einsatzes.
 * @returns `true` bei `LRE 3` und `LRE 3 ohne x`.
 */
export default function istTelefonLre(lre: string): boolean {
  return lre === LreType.LRE_3 || lre === LreType.LRE_3_OHNE_X;
}
