import { describe, expect, test } from 'bun:test';
import { hatInhalt, hatRelease, istBreaking, notizen, stempele, unveroeffentlicht } from '../../scripts/changelog';

const MIT_INHALT = `# Changelog (Frontend)

## Unveröffentlicht

### Behoben
- Erster Punkt.

## 3.1.2 (2026-12-25)

### Neu
- Alt.

## Ältere Einträge (bis 3.0.12, nach Datum)

## 2026-10-29 (248)

- Historie.
`;

const LEER = `# Changelog

## Unveröffentlicht

## 3.1.2 (2026-12-25)

- Alt.
`;

describe('changelog: Abschnitt lesen', () => {
  test('unveroeffentlicht liefert den Text ohne Überschrift', () => {
    expect(unveroeffentlicht(MIT_INHALT)).toBe('### Behoben\n- Erster Punkt.');
  });

  test('hatInhalt: nur mit Listenpunkt', () => {
    expect(hatInhalt(MIT_INHALT)).toBe(true);
    expect(hatInhalt(LEER)).toBe(false);
    expect(hatInhalt('# Changelog\n')).toBe(false);
    expect(hatInhalt('## Unveröffentlicht\n\n### Neu\n')).toBe(false);
  });

  test('hatRelease und notizen finden den Abschnitt der Version', () => {
    expect(hatRelease(MIT_INHALT, '3.1.2')).toBe(true);
    expect(hatRelease(MIT_INHALT, '3.1')).toBe(false);
    expect(notizen(MIT_INHALT, '3.1.2')).toBe('### Neu\n- Alt.');
    expect(notizen(MIT_INHALT, '9.9.9')).toBe('');
  });

  test('Schreibweise Unveroeffentlicht wird erkannt', () => {
    expect(hatInhalt('## Unveroeffentlicht\n\n- Punkt.\n')).toBe(true);
  });
});

describe('changelog: stempeln', () => {
  test('benennt um und legt einen neuen leeren Abschnitt an', () => {
    const neu = stempele(MIT_INHALT, '3.2.0', '2026-12-28');
    expect(neu).toContain(
      '## Unveröffentlicht\n\n## 3.2.0 (2026-12-28)\n\n### Behoben\n- Erster Punkt.\n\n## 3.1.2 (2026-12-25)',
    );
    expect(hatInhalt(neu)).toBe(false);
    expect(notizen(neu, '3.2.0')).toBe('### Behoben\n- Erster Punkt.');
    expect(neu.endsWith('- Historie.\n')).toBe(true);
  });

  test('leerer Abschnitt wirft, mit leerErlaubt kommt die Hinweiszeile', () => {
    expect(() => stempele(LEER, '3.2.0', '2026-12-28')).toThrow('leer');
    const neu = stempele(LEER, '3.2.0', '2026-12-28', true);
    expect(notizen(neu, '3.2.0')).toBe('- Keine fachlichen Änderungen.');
  });

  test('fehlender Abschnitt und doppelte Version werfen', () => {
    expect(() => stempele('# Changelog\n\n## 3.1.2 (2026-12-25)\n- Alt.\n', '3.2.0', '2026-12-28')).toThrow('fehlt');
    expect(() => stempele(MIT_INHALT, '3.1.2', '2026-12-28')).toThrow('schon');
  });
});

describe('changelog: Breaking-Erkennung', () => {
  test.each([
    ['fix(ewt)!: Format geaendert', true],
    ['feat!: neu', true],
    ['fix: x\n\nBody\n\nBREAKING CHANGE: altes Format faellt weg', true],
    ['fix(ewt): kein Bruch', false],
    ['fix: Ausrufezeichen im Text! ok', false],
  ])('%s', (nachricht, erwartet) => {
    expect(istBreaking(nachricht)).toBe(erwartet);
  });
});
