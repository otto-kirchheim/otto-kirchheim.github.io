import { beforeEach, describe, expect, it, vi } from 'bun:test';
import { render } from '@test/reactRender';

const { cookieMock, ladeDatenMock, ladeBenutzerMock, snackbarMock } = (
  vi as typeof vi & { hoisted: <T>(factory: () => T) => T }
).hoisted(() => ({
  cookieMock: vi.fn(),
  ladeDatenMock: vi.fn(),
  ladeBenutzerMock: vi.fn(),
  snackbarMock: vi.fn(),
}));

vi.mock('@/shared/api/token/decodeAccessToken', () => ({ getUserCookie: cookieMock }));
vi.mock('@/pages/admin/api/vorschauDaten', () => ({
  ladeBenutzerPdfDaten: ladeDatenMock,
  ladeVorschauBenutzer: ladeBenutzerMock,
}));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: snackbarMock }));

import { VorschauQuelle } from '@/pages/admin/ui/FormularEditor/VorschauQuelle';
import type { BenutzerVorschau } from '@/pages/admin/ui/FormularEditor/VorschauQuelle';

/** Wählt eine Option: Wert setzen und `change` auslösen (DBSelect hört auf `change`). */
function waehle(auswahl: HTMLSelectElement, wert: string): void {
  auswahl.value = wert;
  auswahl.dispatchEvent(new Event('change', { bubbles: true }));
}

const takt = () => new Promise(resolve => setTimeout(resolve, 50));

function rendere(onChange: (v: BenutzerVorschau | null) => void) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  render(<VorschauQuelle formular="ea" onChange={onChange} />, container);
  return container;
}

describe('VorschauQuelle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
    ladeBenutzerMock.mockResolvedValue([{ _id: 'u1', userName: 'anna' }]);
  });

  it('zeigt sich nicht für Rollen unterhalb Super-Admin und fragt keine Benutzer ab', async () => {
    for (const role of ['team-admin', 'member', undefined]) {
      cookieMock.mockReturnValue(role ? { role } : null);
      const container = rendere(() => undefined);
      await takt();
      expect(container.querySelector('select')).toBeNull();
    }
    expect(ladeBenutzerMock).not.toHaveBeenCalled();
  });

  it('Super-Admin: Beispieldaten sind vorgewählt, Benutzer wählbar, Daten werden gemeldet', async () => {
    cookieMock.mockReturnValue({ role: 'super-admin' });
    ladeDatenMock.mockResolvedValue({ daten: { Daten: { EA: [{}] } }, zeilen: 1 });
    const gemeldet: (BenutzerVorschau | null)[] = [];
    const container = rendere(v => gemeldet.push(v));
    await takt();

    const auswahl = container.querySelector<HTMLSelectElement>('#vorschau-benutzer')!;
    expect(auswahl.value).toBe('');
    expect([...auswahl.options].map(o => o.textContent)).toEqual(['Beispieldaten', 'anna']);

    waehle(auswahl, 'u1');
    await takt();
    expect(ladeDatenMock).toHaveBeenCalledWith('u1', 'ea', expect.any(Number), expect.any(Number));
    expect(gemeldet.at(-1)).toEqual({ daten: { Daten: { EA: [{}] } }, name: 'anna' });
    expect(container.textContent).toContain('1 Einträge');
    expect(container.querySelector('#vorschau-monat')).not.toBeNull();
  });

  it('Rückfall: Ladefehler zeigt Hinweis und meldet wieder Beispieldaten (null)', async () => {
    cookieMock.mockReturnValue({ role: 'super-admin' });
    ladeDatenMock.mockRejectedValue(new Error('Verboten'));
    const gemeldet: (BenutzerVorschau | null)[] = [];
    const container = rendere(v => gemeldet.push(v));
    await takt();

    waehle(container.querySelector<HTMLSelectElement>('#vorschau-benutzer')!, 'u1');
    await takt();
    expect(snackbarMock).toHaveBeenCalled();
    expect(snackbarMock.mock.calls[0]?.[0]).toMatchObject({ status: 'error' });
    expect(gemeldet.at(-1)).toBeNull();
    expect(container.querySelector<HTMLSelectElement>('#vorschau-benutzer')!.value).toBe('');
  });

  it('leerer Monat: Hinweis statt stillem Leerlauf', async () => {
    cookieMock.mockReturnValue({ role: 'super-admin' });
    ladeDatenMock.mockResolvedValue({ daten: {}, zeilen: 0 });
    const container = rendere(() => undefined);
    await takt();
    waehle(container.querySelector<HTMLSelectElement>('#vorschau-benutzer')!, 'u1');
    await takt();
    expect(container.textContent).toContain('Keine Einträge');
  });

  it('nach dem Ausblenden wirkt ein spät eintreffendes Ergebnis nicht mehr', async () => {
    cookieMock.mockReturnValue({ role: 'super-admin' });
    let fertig: (v: { daten: object; zeilen: number }) => void = () => undefined;
    ladeDatenMock.mockReturnValue(new Promise(resolve => (fertig = resolve)));
    const gemeldet: (BenutzerVorschau | null)[] = [];
    const container = rendere(v => gemeldet.push(v));
    await takt();
    waehle(container.querySelector<HTMLSelectElement>('#vorschau-benutzer')!, 'u1');
    await takt();

    render(null, container);
    fertig({ daten: {}, zeilen: 3 });
    await takt();
    expect(gemeldet).toEqual([]);
  });

  it('Formularwechsel verwirft zuerst die Daten des alten Formulars und lädt dann neu', async () => {
    cookieMock.mockReturnValue({ role: 'super-admin' });
    ladeDatenMock.mockResolvedValue({ daten: { Daten: {} }, zeilen: 1 });
    const gemeldet: (BenutzerVorschau | null)[] = [];
    const onChange = (v: BenutzerVorschau | null) => gemeldet.push(v);
    const container = rendere(onChange);
    await takt();
    waehle(container.querySelector<HTMLSelectElement>('#vorschau-benutzer')!, 'u1');
    await takt();
    gemeldet.length = 0;

    render(<VorschauQuelle formular="ber" onChange={onChange} />, container);
    await takt();
    expect(gemeldet[0]).toBeNull();
    expect(ladeDatenMock).toHaveBeenLastCalledWith('u1', 'ber', expect.any(Number), expect.any(Number));
    expect(gemeldet.at(-1)).toMatchObject({ name: 'anna' });
  });
});
