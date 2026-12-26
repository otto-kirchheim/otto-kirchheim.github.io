import { describe, expect, it, vi } from 'bun:test';
import { render } from '@test/reactRender';

const { showModalMock, speichernMock } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  showModalMock: vi.fn(),
  speichernMock: vi.fn(),
}));

vi.mock('@/shared/ui/modal/showModal', () => ({
  default: showModalMock,
  schliesseModal: vi.fn(),
  beiModalSchliessen: vi.fn(),
}));
vi.mock('@/features/ber/model/saveTableDataVorgabenU', () => ({ default: speichernMock }));

import '@/app/features';
import EditorModalVE from '@/features/ber/ui/createEditorModalVE';
import { createCustomTable } from '@/shared/ui/custom-table/CustomTable';
import Storage from '@/shared/lib/storage/Storage';
import { VorgabenUMock } from '@test/mockData';
import type { IVorgabenUvorgabenB } from '@/types';

describe('createEditorModalVE', () => {
  it('merkt die Einstellungen beim Speichern des Dialogs als noch nicht gesendet vor', () => {
    localStorage.clear();
    Storage.setWithTimestamp('VorgabenU', VorgabenUMock, 1000);
    showModalMock.mockImplementation(vnode => {
      const modal = document.createElement('div');
      document.body.appendChild(modal);
      render(vnode as never, modal);
      return modal;
    });
    document.body.innerHTML = '<table id="tableVE"></table>';
    const table = createCustomTable<IVorgabenUvorgabenB>('tableVE', {
      columns: [
        { name: 'Name', title: 'Name' },
        ...['standard', 'beginnB', 'endeB', 'nacht', 'beginnN', 'endeN'].map(name => ({ name, title: name })),
      ],
      rows: [],
    });

    EditorModalVE(table, 'Neu');
    const vnode = showModalMock.mock.calls[0][0] as {
      props: { myRef: { current: HTMLFormElement }; onSubmit: (event: Event) => void };
    };
    vnode.props.myRef.current.checkValidity = () => true;
    vnode.props.onSubmit({ preventDefault: vi.fn() } as unknown as Event);

    expect(Storage.get<number>('VorgabenUOffen', true)).toBe(1000);
    expect(speichernMock).toHaveBeenCalledTimes(1);
  });
});
