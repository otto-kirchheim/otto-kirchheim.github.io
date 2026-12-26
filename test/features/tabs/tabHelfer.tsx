import { vi } from 'bun:test';
import type { ReactElement, ReactNode } from 'react';
import '@/app/features';
import { registerHook } from '@/shared/lib/feature';
import Storage from '@/shared/lib/storage/Storage';
import type { CustomTable, CustomTableTypes } from '@/shared/ui/custom-table/CustomTable';
import type { CustomHTMLTableElement } from '@/types';
import { VorgabenUMock } from '@test/mockData';
import { render, setzeWert } from '@test/reactRender';

/**
 * Gemeinsamer Aufbau der Tab-Tests: echte Tabs, echte Tabellen, echter Storage. Ersetzt sind nur die Grenzen nach
 * aussen (Dialog-Huelle, Speichern, PDF, Snackbar).
 */
export const mocks = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  showModal: vi.fn(),
  saveDaten: vi.fn(),
  generatePDF: vi.fn(),
  snackBar: vi.fn(),
  hilfe: vi.fn(),
}));

vi.mock('@/shared/ui/modal/showModal', () => ({
  default: mocks.showModal,
  schliesseModal: vi.fn(),
  beiModalSchliessen: vi.fn(),
}));
vi.mock('@/shared/lib/ressource/saveDaten', () => ({ default: mocks.saveDaten }));
vi.mock('@/shared/lib/pdf/generatePDF', () => ({ default: mocks.generatePDF }));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: mocks.snackBar }));

registerHook('help:open', mocks.hilfe);

export const warte = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

/** Setzt Benutzer, Zeitraum, Vorgaben und die uebergebenen Zeilen und haengt den Tab ein. */
export async function haengeEin(
  tab: ReactNode,
  daten: Partial<Record<'dataBZ' | 'dataBE' | 'dataE' | 'dataN' | 'dataEA', unknown[]>> = {},
  { monat = 3, jahr = 2026 } = {},
): Promise<HTMLElement> {
  vi.clearAllMocks();
  localStorage.clear();
  document.body.innerHTML = '';
  Storage.set('Benutzer', 'tester');
  Storage.set('Monat', monat);
  Storage.set('Jahr', jahr);
  Storage.set('VorgabenU', VorgabenUMock);
  for (const [key, zeilen] of Object.entries(daten)) Storage.set(key as 'dataE', zeilen);
  mocks.showModal.mockImplementation((vnode: ReactElement) => {
    const dialog = document.createElement('div');
    document.body.appendChild(dialog);
    render(vnode, dialog);
    return dialog;
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  render(tab, container);
  await warte();
  return container;
}

export function tabelle<T extends CustomTableTypes>(id: string): CustomTable<T> {
  return document.querySelector<CustomHTMLTableElement<T>>(`#${id}`)!.instance;
}

export function klick(id: string): void {
  document.querySelector<HTMLButtonElement>(`#${id}`)!.click();
}

/** Titel des zuletzt geoeffneten Dialogs. */
export function dialogTitel(): string | undefined {
  return (mocks.showModal.mock.calls.at(-1)?.[0] as ReactElement<{ title?: string }> | undefined)?.props.title;
}

/** Fuehrt den Knopf `text` der zuletzt gezeigten Snackbar aus. */
export function bestaetige(text = 'Ja'): void {
  const optionen = mocks.snackBar.mock.calls.at(-1)![0] as { actions: { text: string; function?: () => void }[] };
  optionen.actions.find(a => a.text === text)!.function?.();
}

export const meldung = (): string => String((mocks.snackBar.mock.calls.at(-1)?.[0] as { message?: string })?.message);

interface DialogProps {
  myRef: { current: HTMLFormElement };
  onSubmit: (event: { preventDefault: () => void }) => void;
}

/** Zuletzt geoeffneter Formular-Dialog: Felder lesen/setzen und absenden. */
export async function dialog() {
  await warte(); // DB-Felder setzen ihre `id` erst nach dem ersten Effekt.
  const { myRef, onSubmit } = (mocks.showModal.mock.calls.at(-1)![0] as ReactElement<DialogProps>).props;
  const form = myRef.current;
  const feld = <T extends HTMLElement = HTMLInputElement>(id: string): T => form.querySelector<T & Element>(`#${id}`)!;
  return {
    form,
    feld,
    /** Setzt ein Feld so, dass auch React-Handler die Aenderung sehen. */
    setze(id: string, wert: string): void {
      const el = feld<HTMLInputElement>(id);
      setzeWert(el, wert);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    absenden: (): void => onSubmit({ preventDefault: () => {} }),
  };
}
