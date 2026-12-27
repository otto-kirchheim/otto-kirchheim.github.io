import { afterAll, beforeEach, describe, expect, it } from 'bun:test';

import '@/app/features';
import type { IDatenEWT } from '@/shared/types';
import Storage from '@/shared/lib/storage/Storage';
import { onEvent } from '@/shared/lib/events/appEvents';
import { isEwtInMonat } from '@/shared/lib/date/getMonatFromItem';
import { createCustomTable } from '@/shared/ui/custom-table/CustomTable';
import persistEwtTableData from '@/features/ewt/model/persistEwtTableData';

const nachtschicht: IDatenEWT = {
  _id: 'ewt-1',
  Tag: '2026-01-31',
  Buchungstag: '2026-02-01',
  Einsatzort: '',
  Schicht: 'N',
  abWE: '',
  ab1E: '',
  anEE: '',
  beginE: '22:00',
  endeE: '06:00',
  abEE: '',
  an1E: '',
  anWE: '',
  berechnen: true,
};

describe('EWT-Nachtschicht am Monatsletzten aus der Folgemonatsansicht verschoben', () => {
  const verschoben: string[] = [];
  const abmelden = onEvent('ewt:persisted', daten => verschoben.push(...(daten.verschoben ?? [])));

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '<table id="tableE"></table>';
    Storage.set('Jahr', 2026);
    Storage.set('Monat', 2);
    verschoben.length = 0;
  });

  afterAll(abmelden);

  it('bleibt im Storage und wird als verschoben gemeldet', () => {
    Storage.set('dataE', [nachtschicht]);
    const table = createCustomTable<IDatenEWT>('tableE', {
      columns: [{ name: 'Tag', title: 'Tag' }],
      rows: [{ ...nachtschicht }],
    });
    table.rows.setFilter(row => isEwtInMonat(row, 2));

    const [row] = table.rows.array;
    row.val({ ...nachtschicht, Tag: '2026-01-30', Buchungstag: '2026-01-31' });
    persistEwtTableData(table);

    expect(Storage.get<IDatenEWT[]>('dataE', true)).toMatchObject([{ _id: 'ewt-1', Tag: '2026-01-30' }]);
    expect(verschoben).toEqual(['ewt-1']);
  });

  it('loest die Vormerkung einer ausgeblendeten, inzwischen gespeicherten Zeile', () => {
    const januar: IDatenEWT = { ...nachtschicht, Tag: '2026-01-30', Buchungstag: '2026-01-31' };
    Storage.set('dataE', [{ ...januar, __localState: 'modified' }]);
    const table = createCustomTable<IDatenEWT>('tableE', {
      columns: [{ name: 'Tag', title: 'Tag' }],
      rows: [{ ...januar }],
    });
    table.rows.setFilter(row => isEwtInMonat(row, 2));

    persistEwtTableData(table);

    expect(Storage.get<IDatenEWT[]>('dataE', true)).toMatchObject([{ _id: 'ewt-1', __localState: 'unchanged' }]);
  });
});
