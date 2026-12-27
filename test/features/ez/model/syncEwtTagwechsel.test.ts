import { beforeEach, describe, expect, it, vi } from 'bun:test';
import type { IDatenEA, IDatenEWT, IDatenN } from '@/shared/types';
import Storage from '@/shared/lib/storage/Storage';

const { snackBar, mockPublishEvent } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  snackBar: vi.fn(),
  mockPublishEvent: vi.fn(),
}));

vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: snackBar }));
vi.mock('@/shared/lib/events/appEvents', () => ({ publishEvent: mockPublishEvent }));

import syncNebengeld from '@/features/ez/model/syncEwtToNeben';
import syncEa from '@/features/ea/model/syncEwtToEa';

type Gespeichert<T> = T & { __localState?: string };

const ewt: IDatenEWT = {
  _id: 'ewt-1',
  Tag: '2026-03-07',
  Buchungstag: '2026-03-07',
  Einsatzort: '',
  Schicht: 'T',
  abWE: '',
  ab1E: '',
  anEE: '',
  beginE: '08:00',
  endeE: '16:00',
  abEE: '',
  an1E: '',
  anWE: '',
  berechnen: true,
};

const nebenbezug = (werte: Partial<Gespeichert<IDatenN>>): Gespeichert<IDatenN> => ({
  _id: 'n-1',
  EWT: 'ewt-1',
  Tag: '05.03.2026',
  Beginn: '06:00',
  Ende: '14:00',
  Auftragsnummer: '',
  ...werte,
});

const gespeichert = () => Storage.get<Gespeichert<IDatenN>[]>('dataN', { default: [] });
const meldungen = () => snackBar.mock.calls.map(call => (call[0] as { status: string; message: string }).status);

describe('EWT-Tag geaendert: verknuepfte Eintraege', () => {
  beforeEach(() => {
    localStorage.clear();
    snackBar.mockReset();
  });

  it('Nebenbezug wandert mit, wird als geaendert markiert und gemeldet', () => {
    Storage.set('dataN', [nebenbezug({ __localState: 'unchanged' })]);

    syncNebengeld([ewt], ['ewt-1']);

    expect(gespeichert()[0]).toMatchObject({
      Tag: '07.03.2026',
      Beginn: '08:00',
      Ende: '16:00',
      __localState: 'modified',
    });
    expect(meldungen()).toEqual(['info']);
  });

  it('Entgeltausgleich wandert mit', () => {
    Storage.set('dataEA', [
      { _id: 'ea-1', EWT: 'ewt-1', Tag: '05.03.2026', Dauer: '01:00', Taetigkeit: '', Entgeltgruppe: '' },
    ] satisfies IDatenEA[]);

    syncEa([ewt], ['ewt-1']);

    expect(Storage.get<IDatenEA[]>('dataEA', true)[0]).toMatchObject({ Tag: '07.03.2026', Dauer: '07:30' });
    expect(meldungen()).toEqual(['info']);
  });

  it('ohne geaenderten Tag bleibt ein abweichender Eintrag an seinem Tag', () => {
    Storage.set('dataN', [nebenbezug({})]);

    syncNebengeld([ewt]);

    expect(gespeichert()[0].Tag).toBe('05.03.2026');
    expect(meldungen()).toEqual([]);
  });

  it('Zieltag belegt: Tag bleibt, Zeiten folgen, Warnung', () => {
    Storage.set('dataN', [nebenbezug({}), nebenbezug({ _id: 'n-2', EWT: undefined, Tag: '07.03.2026' })]);

    syncNebengeld([ewt], ['ewt-1']);

    expect(gespeichert()[0]).toMatchObject({ Tag: '05.03.2026', Beginn: '08:00' });
    expect(meldungen()).toEqual(['warning']);
  });

  it('ein geloeschter Eintrag am Zieltag blockiert nicht', () => {
    Storage.set('dataN', [
      nebenbezug({}),
      nebenbezug({ _id: 'n-2', EWT: undefined, Tag: '07.03.2026', __localState: 'deleted' }),
    ]);

    syncNebengeld([ewt], ['ewt-1']);

    expect(gespeichert()[0].Tag).toBe('07.03.2026');
    expect(meldungen()).toEqual(['info']);
  });
});
