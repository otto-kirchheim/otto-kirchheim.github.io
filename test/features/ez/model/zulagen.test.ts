import { beforeEach, describe, expect, it, mock, vi } from 'bun:test';

const { storageGetMock } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  storageGetMock: vi.fn(),
}));

async function loadNebenZulagenUtils() {
  mock.module('@/shared/lib/storage/Storage', () => ({
    default: {
      get: storageGetMock,
    },
  }));

  return import('@/features/ez/model/nebengeldZulagen');
}

describe('nebengeldZulagen', () => {
  beforeEach(() => {
    mock.restore();
    vi.clearAllMocks();
    storageGetMock.mockReturnValue({ Einstellungen: { benoetigteZulagen: ['811', '839'] } });
  });

  it('liefert nur die in Einstellungen ausgewählten Zulagen', async () => {
    const { getConfiguredNebenZulagen } = await loadNebenZulagenUtils();

    expect(getConfiguredNebenZulagen().map(item => item.code)).toEqual(['811', '839']);
  });

  it('normalisiert Legacy-040-Felder auf die neue Zulagenliste', async () => {
    const { normalizeNebengeldZulagen } = await loadNebenZulagenUtils();

    expect(normalizeNebengeldZulagen({ anzahl040N: 2 })).toEqual([{ Typ: '040', Wert: 2 }]);
  });

  it('validiert exklusive und minutenbasierte Zulagen', async () => {
    const { validateNebengeldZulagen } = await loadNebenZulagenUtils();

    expect(
      validateNebengeldZulagen([
        { Typ: '839', Wert: 90 },
        { Typ: '811', Wert: 120 },
      ]),
    ).toContain('839 darf innerhalb der Kategorie an diesem Tag nicht mit anderen Zulagen kombiniert werden.');

    expect(validateNebengeldZulagen([{ Typ: '811', Wert: 30 }])).toContain(
      '811 erfordert mindestens 60 Minuten pro Tag.',
    );
  });

  it('lässt 839 nur einmal am Tag zu, auch auf zwei Einträge verteilt', async () => {
    const { validateNebengeldZulagen } = await loadNebenZulagenUtils();
    const meldung = '839 darf nur 1x pro Tag erfasst werden.';

    expect(validateNebengeldZulagen([{ Typ: '839', Wert: 1 }])).toEqual([]);
    expect(validateNebengeldZulagen([{ Typ: '839', Wert: 2 }])).toContain(meldung);
    expect(
      validateNebengeldZulagen([
        { Typ: '839', Wert: 1 },
        { Typ: '839', Wert: 1 },
      ]),
    ).toContain(meldung);
    expect(
      validateNebengeldZulagen([
        { Typ: '839', Wert: 1 },
        { Typ: '811', Wert: 60 },
      ]),
    ).not.toEqual([]);
  });
});
