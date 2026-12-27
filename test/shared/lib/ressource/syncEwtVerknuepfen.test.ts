import { beforeEach, describe, expect, it, vi } from 'bun:test';
import type { IDatenEA, IDatenEWT, IDatenN } from '@/shared/types';
import Storage from '@/shared/lib/storage/Storage';
import { createCustomTable } from '@/shared/ui/custom-table/CustomTable';

const { snackBar } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  snackBar: vi.fn(),
}));

vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: snackBar }));
vi.mock('@/shared/lib/events/appEvents', () => ({ publishEvent: vi.fn() }));

import syncEa from '@/features/ea/model/syncEwtToEa';
import syncNebengeld from '@/features/ez/model/syncEwtToNeben';

const ewt = (_id: string, Tag = '2026-03-09', werte: Partial<IDatenEWT> = {}) =>
  ({ _id, Tag, Buchungstag: Tag, Schicht: 'T', beginE: '07:00', endeE: '15:45', ...werte }) as IDatenEWT;

const ea = (werte: Partial<IDatenEA> = {}): IDatenEA => ({
  Tag: '09.03.2026',
  Dauer: '05:00',
  Taetigkeit: 'x',
  Entgeltgruppe: '',
  ...werte,
});

const gespeicherteEA = () => Storage.get<IDatenEA[]>('dataEA', { default: [] });

describe('Neu gespeicherte EWT: ungesendete Zeilen verknüpfen', () => {
  beforeEach(() => {
    localStorage.clear();
    snackBar.mockReset();
  });

  it('verknüpft die ungesendete EA-Zeile desselben Tags und übernimmt die Dauer', () => {
    Storage.set('dataEA', [ea()]);

    syncEa([ewt('neu')], undefined, ['neu']);

    expect(gespeicherteEA()[0]).toMatchObject({ EWT: 'neu', Dauer: expect.not.stringMatching('05:00') });
    expect(snackBar.mock.calls[0][0]).toMatchObject({ status: 'info' });
  });

  it('verknüpft auch eine ungesendete Neben-Zeile', () => {
    Storage.set('dataN', [{ Tag: '09.03.2026', Beginn: '01:00', Ende: '02:00', Auftragsnummer: '' } as IDatenN]);

    syncNebengeld([ewt('neu')], undefined, ['neu']);

    expect(Storage.get<IDatenN[]>('dataN', true)[0]).toMatchObject({ EWT: 'neu', Beginn: '07:00', Ende: '15:45' });
  });

  it.each([
    ['schon auf dem Server gespeicherte Zeilen', [ea({ _id: 'ea-1' })], [ewt('neu')], ['neu']],
    ['zwei EWT am selben Tag', [ea()], [ewt('neu'), ewt('zweite')], ['neu']],
    ['eine schon vorhandene EWT', [ea()], [ewt('alt')], ['neu']],
    ['eine EWT, die ein anderer Eintrag nutzt', [ea({ _id: 'ea-1', EWT: 'neu' }), ea()], [ewt('neu')], ['neu']],
    ['eine EWT an einem anderen Tag', [ea()], [ewt('neu', '2026-03-10')], ['neu']],
  ])('lässt %s unverknüpft', (_name, zeilen, ewts, neu) => {
    Storage.set('dataEA', zeilen);

    syncEa(ewts, undefined, neu);

    expect(gespeicherteEA().at(-1)!.EWT).toBeUndefined();
  });

  /** Online angelegte Zeilen stehen nur in der Tabelle, noch nicht im Storage. */
  function tabelle(zeilen: IDatenEA[]) {
    document.body.innerHTML = '';
    const el = document.createElement('table');
    el.id = 'tableEA';
    document.body.appendChild(el);
    const table = createCustomTable<IDatenEA>('tableEA', { columns: [{ name: 'Tag', title: 'Tag' }], rows: [] });
    for (const zeile of zeilen) table.rows.add(zeile);
    return table;
  }

  it('verknüpft eine Zeile, die nur in der Tabelle steht, und meldet das', () => {
    const table = tabelle([ea()]);

    syncEa([ewt('neu')], undefined, ['neu']);

    expect(table.rows.array[0].cells.EWT).toBe('neu');
    expect(table.rows.array[0]._state).toBe('new');
    expect(snackBar.mock.calls[0][0]).toMatchObject({ status: 'info' });
  });

  it('meldet die Verknüpfung nur einmal, wenn die Zeile auch im Storage steht', () => {
    tabelle([ea()]);
    Storage.set('dataEA', [ea()]);

    syncEa([ewt('neu')], undefined, ['neu']);

    expect(String((snackBar.mock.calls[0][0] as { message: string }).message).split('verknüpft')).toHaveLength(2);
  });

  it('lässt zwei ungesendete Zeilen desselben Tags unverknüpft', () => {
    const table = tabelle([ea(), ea({ Taetigkeit: 'y' })]);

    syncEa([ewt('neu')], undefined, ['neu']);

    expect(table.rows.array.map(row => row.cells.EWT)).toEqual([undefined, undefined]);
  });

  it('nutzt keine EWT, die schon eine Tabellenzeile hat', () => {
    const table = tabelle([ea({ EWT: 'neu' }), ea()]);

    syncEa([ewt('neu')], undefined, ['neu']);

    expect(table.rows.array[1].cells.EWT).toBeUndefined();
  });

  it('verknüpft nichts, wenn Storage und Tabelle verschiedene offene Zeilen desselben Tags haben', () => {
    const table = tabelle([ea({ Taetigkeit: 'y' })]);
    Storage.set('dataEA', [ea()]);

    syncEa([ewt('neu')], undefined, ['neu']);

    expect(table.rows.array[0].cells.EWT).toBeUndefined();
    expect(gespeicherteEA()[0].EWT).toBeUndefined();
  });
});
