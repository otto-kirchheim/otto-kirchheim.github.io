import { beforeEach, describe, expect, it, vi } from 'bun:test';
import '@/app/features';
import { feldMitBeschriftung, render, setzeWert } from '@test/reactRender';

const api = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  fetchAdminResource: vi.fn(),
  fetchAdminResourceById: vi.fn(),
  fetchAdminResourceYears: vi.fn(),
  updateAdminDoc: vi.fn(),
  deleteAdminDoc: vi.fn(),
  fetchAdminUserNameMap: vi.fn(),
  fetchAdminUserLoginMap: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock('@/pages/admin/api/api', () => api);
vi.mock('@/shared/ui/dialog/confirmDialog', () => ({ confirmDialog: api.confirm }));

const { AdminResourceBrowser } = await import('@/pages/admin/ui/AdminResourceBrowser');
const { ladeAdminFeatures } = await import('@/pages/admin/adminFeatures');
await ladeAdminFeatures();

const USER = 'a'.repeat(24);
const EWT_ID = 'e'.repeat(24);
const nebengeld = (id: string, extra: Record<string, unknown> = {}) => ({
  _id: id.repeat(24),
  User: USER,
  EWT: EWT_ID,
  Jahr: 2026,
  Monat: 3,
  Tag: '2026-03-02T00:00:00.000Z',
  Beginn: '07:00',
  Ende: '15:45',
  Auftragsnummer: '123456789',
  Zulagen: [{ Typ: 'x' }],
  createdAt: '2026-03-02T10:00:00.000Z',
  updatedAt: '2026-03-03T10:00:00.000Z',
  ...extra,
});
const ewt = {
  _id: EWT_ID,
  User: USER,
  Jahr: 2026,
  Monat: 3,
  Tag: '2026-03-02T00:00:00.000Z',
  Schicht: 'T',
  berechnen: true,
};

const warte = async (): Promise<void> => {
  for (let runde = 0; runde < 3; runde++) await new Promise(resolve => setTimeout(resolve, 0));
};
const zeilen = (): string[] => [...document.querySelectorAll('tbody tr')].map(tr => tr.textContent ?? '');
const knoepfe = (): HTMLButtonElement[] => [...document.querySelectorAll('button')];
const knopf = (text: string): HTMLButtonElement => {
  const treffer = knoepfe().find(b => b.textContent?.trim().endsWith(text));
  if (!treffer) throw new Error(`Knopf "${text}" nicht gefunden`);
  return treffer;
};
const symbolKnoepfe = (tooltip: string): HTMLButtonElement[] => knoepfe().filter(b => b.textContent?.includes(tooltip));
const reiter = (kurz: string): HTMLButtonElement =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(b => b.textContent?.endsWith(kurz))!;
const dialog = (): HTMLElement | null => document.querySelector('.dialog-koerper');
const feld = <T extends HTMLElement = HTMLInputElement>(titel: string): T =>
  feldMitBeschriftung<T>(dialog() ?? document.body, titel)!;

async function klick(element: HTMLElement): Promise<void> {
  element.click();
  await warte();
}

function waehle(element: HTMLInputElement | HTMLSelectElement, wert: string): void {
  setzeWert(element, wert);
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

async function zeige(onNavigateToUser?: (id: string) => void, kurz = 'NG'): Promise<void> {
  const container = document.createElement('div');
  document.body.append(container);
  render(<AdminResourceBrowser onNavigateToUser={onNavigateToUser} />, container);
  await warte();
  await klick(reiter(kurz));
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
  api.fetchAdminUserNameMap.mockResolvedValue({ [USER]: 'Max Muster' });
  api.fetchAdminUserLoginMap.mockResolvedValue({ [USER]: 'mmuster' });
  api.fetchAdminResourceYears.mockResolvedValue([2025, 2026]);
  api.fetchAdminResource.mockImplementation((endpoint: string) =>
    Promise.resolve(
      endpoint === 'nebengeld'
        ? { data: [nebengeld('1'), nebengeld('2', { Tag: null })], total: 2 }
        : { data: [], total: 0 },
    ),
  );
  api.fetchAdminResourceById.mockResolvedValue(ewt);
  api.updateAdminDoc.mockImplementation((_ep: string, id: string, daten: Record<string, unknown>) =>
    Promise.resolve({ ...nebengeld('1'), ...daten, _id: id }),
  );
  api.deleteAdminDoc.mockResolvedValue(undefined);
  api.confirm.mockResolvedValue(true);
});

describe('AdminResourceBrowser: Liste', () => {
  it('zeigt die Ressource des Reiters mit Benutzernamen und lesbaren Werten', async () => {
    await zeige();

    expect(api.fetchAdminResource).toHaveBeenLastCalledWith('nebengeld', expect.objectContaining({ page: 1 }));
    expect(zeilen()[0]).toContain('…11111111');
    expect(zeilen()[0]).toContain('Max Muster');
    expect(zeilen()[0]).toContain('02.03.2026');
    expect(zeilen()[1]).toContain('—');
    expect(document.body.textContent).toContain('2 Einträge · Seite 1/1');
  });

  it('lädt beim Reiterwechsel die andere Ressource', async () => {
    await zeige();
    await klick(reiter('EA'));

    expect(api.fetchAdminResource).toHaveBeenLastCalledWith('entgeltausgleich', expect.anything());
    expect(zeilen()).toEqual(['Keine Einträge ']);
  });

  it('filtert nach Benutzer, Jahr und Monat und setzt wieder zurück', async () => {
    await zeige();

    waehle(feld('Alle Benutzer (Name oder Benutzername eingeben…)'), 'Max Muster (mmuster)');
    waehle(feld<HTMLSelectElement>('Jahr'), '2025');
    waehle(feld<HTMLSelectElement>('Monat'), '3');
    await klick(knopf('Filtern'));

    expect(api.fetchAdminResource).toHaveBeenLastCalledWith(
      'nebengeld',
      expect.objectContaining({ userId: USER, jahr: 2025, monat: 3 }),
    );
    expect(document.body.textContent).toContain('User: Max Muster');
    expect(document.body.textContent).toContain('Monat: März');

    await klick(knopf('Zurücksetzen'));

    expect(api.fetchAdminResource).toHaveBeenLastCalledWith(
      'nebengeld',
      expect.objectContaining({ userId: undefined, jahr: undefined, monat: undefined }),
    );
    expect(document.body.textContent).not.toContain('User: Max Muster');
  });

  it('löscht den Benutzer-Filter mit dem Kreuz', async () => {
    await zeige();
    waehle(feld('Alle Benutzer (Name oder Benutzername eingeben…)'), 'Max Muster (mmuster)');

    await klick(document.querySelector<HTMLButtonElement>('[title="Benutzer-Filter löschen"]')!);
    await klick(knopf('Filtern'));

    expect(api.fetchAdminResource).toHaveBeenLastCalledWith(
      'nebengeld',
      expect.objectContaining({ userId: undefined }),
    );
  });

  it('blättert und aktualisiert', async () => {
    api.fetchAdminResource.mockResolvedValue({ data: [nebengeld('1')], total: 60 });
    await zeige();

    await klick(document.querySelector<HTMLButtonElement>('[aria-label="Nächste Seite"]')!);
    expect(document.body.textContent).toContain('Seite 2/3');

    await klick(knopf('Aktualisieren'));
    expect(api.fetchAdminResource).toHaveBeenLastCalledWith('nebengeld', expect.objectContaining({ page: 2 }));
  });

  it('meldet einen Ladefehler und lässt ihn schließen', async () => {
    api.fetchAdminResource.mockRejectedValue(new Error('Server nicht erreichbar'));
    await zeige();
    expect(document.body.textContent).toContain('Server nicht erreichbar');

    await klick(knopf('×'));
    expect(document.body.textContent).not.toContain('Server nicht erreichbar');
  });

  it('löscht erst nach Rückfrage und nennt einen Fehler', async () => {
    await zeige();

    api.confirm.mockResolvedValueOnce(false);
    await klick(symbolKnoepfe('Löschen')[0]);
    expect(api.deleteAdminDoc).not.toHaveBeenCalled();

    await klick(symbolKnoepfe('Löschen')[0]);
    expect(api.deleteAdminDoc).toHaveBeenCalledWith('nebengeld', '1'.repeat(24));
    expect(zeilen()).toHaveLength(1);
    expect(document.body.textContent).toContain('1 Einträge');

    api.deleteAdminDoc.mockRejectedValue(new Error('Verknüpft, nicht löschbar'));
    await klick(symbolKnoepfe('Löschen')[0]);
    expect(document.body.textContent).toContain('Verknüpft, nicht löschbar');
    expect(zeilen()).toHaveLength(1);
  });

  it('springt über das Lupen-Symbol zum Profil', async () => {
    const zumProfil = vi.fn();
    await zeige(zumProfil);

    await klick(symbolKnoepfe('Zum Profil')[0]);

    expect(zumProfil).toHaveBeenCalledWith(USER);
    expect(dialog()).toBeNull();
  });
});

describe('AdminResourceBrowser: Bearbeiten', () => {
  async function oeffne(onNavigateToUser?: (id: string) => void): Promise<void> {
    await zeige(onNavigateToUser);
    await klick(symbolKnoepfe('Bearbeiten')[0]);
  }

  it('sendet nur änderbare Felder und übernimmt die Antwort in die Liste', async () => {
    await oeffne();

    setzeWert(feld('Auftragsnummer'), '987654321');
    setzeWert(feld('Beginn'), '08:00');
    setzeWert(feld('Tag'), '2026-03-04');
    setzeWert(feld('Jahr'), '2025');
    await klick(knopf('Speichern'));

    const [endpoint, id, daten] = api.updateAdminDoc.mock.calls[0] as [string, string, Record<string, unknown>];
    expect([endpoint, id]).toEqual(['nebengeld', '1'.repeat(24)]);
    expect(daten).toEqual({
      EWT: EWT_ID,
      Jahr: 2025,
      Monat: 3,
      Tag: '2026-03-04T00:00:00.000Z',
      Beginn: '08:00',
      Ende: '15:45',
      Auftragsnummer: '987654321',
      Zulagen: [{ Typ: 'x' }],
    });
    expect(dialog()).toBeNull();
    expect(zeilen()[0]).toContain('04.03.2026');
  });

  it('bleibt bei einem Speicherfehler offen', async () => {
    api.updateAdminDoc.mockRejectedValue(new Error('Validierung fehlgeschlagen'));
    await oeffne();

    await klick(knopf('Speichern'));

    expect(dialog()?.textContent).toContain('Validierung fehlgeschlagen');
    expect(knopf('Speichern').disabled).toBe(false);
  });

  it('speichert bei ungültigem JSON nicht', async () => {
    await oeffne();
    await klick(dialog()!.querySelector<HTMLElement>('.json-editor__kopf')!);
    setzeWert(dialog()!.querySelector('textarea')!, '[kaputt');

    await klick(knopf('Speichern'));

    expect(api.updateAdminDoc).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain('Bitte alle JSON-Fehler beheben.');
  });

  it('führt vom Dialog zum Profil des Benutzers', async () => {
    const zumProfil = vi.fn();
    await oeffne(zumProfil);
    expect(dialog()?.textContent).toContain('Max Muster');

    const imDialog = [...dialog()!.querySelectorAll('button')].find(b => b.textContent?.includes('Zum Profil'))!;
    await klick(imDialog);

    expect(zumProfil).toHaveBeenCalledWith(USER);
    expect(dialog()).toBeNull();
  });

  it('öffnet den verknüpften Eintrag in seiner Ressource', async () => {
    await oeffne();

    await klick(knopf('Einsatzwechseltätigkeit'));
    // Die App oeffnet den Dialog verzoegert; bis dahin abfragen statt fest warten.
    for (let versuch = 0; versuch < 100 && !dialog(); versuch++) await new Promise(resolve => setTimeout(resolve, 10));

    expect(api.fetchAdminResourceById).toHaveBeenCalledWith('einsatzwechseltaetigkeiten', EWT_ID);
    expect(reiter('EWT').getAttribute('aria-selected')).toBe('true');
    expect(document.body.textContent).toContain('Einsatzwechseltätigkeit bearbeiten');
    expect(feld<HTMLSelectElement>('Schicht').value).toBe('T');
  });

  it('meldet, wenn der verknüpfte Eintrag fehlt', async () => {
    // Verzoegert wie ein echter Aufruf: das Neuladen des Reiters laeuft vorher an.
    api.fetchAdminResourceById.mockImplementation(
      () => new Promise((_resolve, reject) => setTimeout(() => reject(new Error('404')), 20)),
    );
    await oeffne();

    await klick(knopf('Einsatzwechseltätigkeit'));
    await new Promise(resolve => setTimeout(resolve, 40));

    expect(document.body.textContent).toContain('Verlinkter Einsatzwechseltätigkeit-Eintrag nicht gefunden');
    expect(dialog()).toBeNull();
  });
});
