import { describe, expect, it, vi } from 'bun:test';
import { render } from '@test/reactRender';

const { showModalMock } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  showModalMock: vi.fn(),
}));

vi.mock('@/shared/ui/modal/showModal', () => ({ default: showModalMock, beiModalSchliessen: vi.fn() }));

import '@/app/features';
import createAddModalNeben from '@/features/ez/ui/createAddModalNeben';
import Storage from '@/shared/lib/storage/Storage';
import type { CustomTable } from '@/shared/ui/custom-table/CustomTable';
import type { IDatenN } from '@/types';
import { VorgabenUMock } from '@test/mockData';

const ewt = (_id: string, Tag: string, beginE: string, endeE: string) => ({
  _id,
  Tag,
  Buchungstag: Tag,
  Schicht: 'T',
  Einsatzort: '',
  beginE,
  endeE,
  berechnen: false,
});

describe('createAddModalNeben, EWT-Tag ohne Zeiten', () => {
  it('laesst den Tag nicht waehlen, weil Beginn und Ende fehlen wuerden', () => {
    localStorage.clear();
    Storage.set('VorgabenU', VorgabenUMock);
    Storage.set('Benutzer', 'x');
    Storage.set('Monat', 3);
    Storage.set('Jahr', 2026);
    Storage.set('dataE', [ewt('a', '2026-03-02', '07:00', '15:45'), ewt('b', '2026-03-03', '', '')]);
    const container = document.createElement('div');
    document.body.appendChild(container);
    showModalMock.mockImplementation(vnode => {
      render(vnode as never, container);
      return container;
    });

    createAddModalNeben({} as CustomTable<IDatenN>);

    const optionen = [...container.querySelectorAll<HTMLOptionElement>('#Tag option')].filter(o => o.value);
    expect(optionen.map(o => o.disabled)).toEqual([false, true]);
    expect(optionen[1].textContent).toContain('ohne Zeiten');
  });
});
