import { beforeEach, describe, expect, it, vi } from 'bun:test';
import { feldMitBeschriftung, render, setzeWert } from '@test/reactRender';

const api = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  fetchAdminUserProfiles: vi.fn(),
  updateAdminUserProfileDoc: vi.fn(),
  setAdminEmailVerified: vi.fn(),
  fetchAdminPasskeys: vi.fn(),
  deleteAdminPasskey: vi.fn(),
  fetchAdminUserEmailVerified: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock('@/pages/admin/api/api', () => api);
vi.mock('@/shared/ui/dialog/confirmDialog', () => ({ confirmDialog: api.confirm }));

const { AdminUserProfileEditor } = await import('@/pages/admin/ui/AdminUserProfileEditor');

const USER_ID = 'a'.repeat(24);
const profil = (id: string, pers: Record<string, unknown>) => ({
  _id: id,
  User: USER_ID,
  Pers: pers,
  Fahrzeit: [],
  Arbeitszeit: {},
  VorgabenB: [],
  Einstellungen: {},
});
const max = () => profil('p1', { Vorname: 'Max', Nachname: 'Muster', OE: ['V', 'IW'], kmArbeitsort: 5, TB: 'Altwert' });
const erika = () => profil('p2', { Vorname: 'Erika', Nachname: 'Beispiel', OE: ['I', 'NA'] });

/** Mehrere Runden: erst die Antwort, dann das nachgelagerte Neuzeichnen. */
const warte = async (): Promise<void> => {
  for (let runde = 0; runde < 3; runde++) await new Promise(resolve => setTimeout(resolve, 0));
};
const zeilen = (): string[] => [...document.querySelectorAll('tbody tr')].map(tr => tr.textContent ?? '');
const knopf = (text: string): HTMLButtonElement => {
  const treffer = [...document.querySelectorAll('button')].find(b => b.textContent?.trim().endsWith(text));
  if (!treffer) throw new Error(`Knopf "${text}" nicht gefunden`);
  return treffer;
};
const symbolKnopf = (tooltip: string): HTMLButtonElement =>
  [...document.querySelectorAll('button')].find(b => b.textContent?.includes(tooltip))!;
const feld = (titel: string): HTMLInputElement => feldMitBeschriftung<HTMLInputElement>(document.body, titel)!;
const dialogOffen = (): boolean => document.body.textContent?.includes('UserProfile:') ?? false;

async function klick(element: HTMLElement): Promise<void> {
  element.click();
  await warte();
}

async function zeige(props: { initialSearch?: string } = {}): Promise<void> {
  const container = document.createElement('div');
  document.body.append(container);
  render(<AdminUserProfileEditor {...props} />, container);
  await warte();
}

async function oeffneErstes(): Promise<void> {
  await zeige();
  await klick(symbolKnopf('Bearbeiten'));
}

/** Klappt den JSON-Block mit diesem Titel auf und liefert sein Textfeld. */
async function jsonFeld(titel: string): Promise<HTMLTextAreaElement> {
  const block = [...document.querySelectorAll('label')].find(l => l.textContent === titel)!.parentElement!;
  if (!block.querySelector('textarea')) await klick(block.querySelector<HTMLElement>('.json-editor__kopf')!);
  return block.querySelector('textarea')!;
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
  api.fetchAdminUserProfiles.mockResolvedValue({ data: [max(), erika()], total: 2 });
  api.fetchAdminPasskeys.mockResolvedValue([{ credentialId: 'cred-12345678', name: 'Handy' }]);
  api.fetchAdminUserEmailVerified.mockResolvedValue({ emailVerified: false });
  api.updateAdminUserProfileDoc.mockImplementation((id: string, daten: Record<string, unknown>) =>
    Promise.resolve({ _id: id, User: USER_ID, ...daten }),
  );
  api.setAdminEmailVerified.mockResolvedValue(undefined);
  api.deleteAdminPasskey.mockResolvedValue(undefined);
  api.confirm.mockResolvedValue(true);
});

describe('AdminUserProfileEditor: Liste', () => {
  it('zeigt Name und OE und filtert nach beidem', async () => {
    await zeige();
    expect(zeilen()).toHaveLength(2);

    setzeWert(feld('Name oder OE suchen…'), 'erika');
    expect(zeilen()).toEqual([expect.stringContaining('Erika Beispiel')]);

    setzeWert(feld('Name oder OE suchen…'), 'iw');
    expect(zeilen()).toEqual([expect.stringContaining('Max Muster')]);

    setzeWert(feld('Name oder OE suchen…'), 'niemand');
    expect(zeilen()).toEqual(['Keine Profile']);
  });

  it('meldet einen Ladefehler', async () => {
    api.fetchAdminUserProfiles.mockRejectedValue(new Error('Server nicht erreichbar'));
    await zeige();

    expect(document.body.textContent).toContain('Server nicht erreichbar');
  });

  it('blättert seitenweise', async () => {
    api.fetchAdminUserProfiles.mockResolvedValue({ data: [max()], total: 45 });
    await zeige();
    expect(document.body.textContent).toContain('Gesamt: 45 · Seite 1/3');

    await klick(document.querySelector<HTMLButtonElement>('[aria-label="Nächste Seite"]')!);

    expect(api.fetchAdminUserProfiles).toHaveBeenLastCalledWith({ page: 2, limit: 20 });
    expect(document.body.textContent).toContain('Seite 2/3');
  });

  it('übernimmt einen Suchbegriff von außen', async () => {
    await zeige({ initialSearch: 'Erika' });

    expect(zeilen()).toEqual([expect.stringContaining('Erika Beispiel')]);
  });

  it('öffnet bei einer Benutzer-Id direkt dessen Profil', async () => {
    await zeige({ initialSearch: USER_ID });
    await warte();

    expect(api.fetchAdminUserProfiles).toHaveBeenCalledWith({ userId: USER_ID });
    expect(dialogOffen()).toBe(true);
  });
});

describe('AdminUserProfileEditor: Bearbeiten', () => {
  it('speichert geänderte Felder mit passenden Typen und schließt den Dialog', async () => {
    await oeffneErstes();

    setzeWert(feld('Vorname'), 'Moritz');
    setzeWert(feld('km Arbeitsort'), '12');
    const fahrzeit = await jsonFeld('Fahrzeit');
    setzeWert(fahrzeit, '[{"key":"A"}]');
    await klick(knopf('Profil speichern'));

    expect(api.updateAdminUserProfileDoc).toHaveBeenCalledWith('p1', {
      Pers: {
        Vorname: 'Moritz',
        Nachname: 'Muster',
        OE: ['V', 'IW'],
        kmArbeitsort: 12,
        TB: 'Altwert',
        Taetigkeit: '',
        Entgeltgruppe: '',
      },
      Fahrzeit: [{ key: 'A' }],
      Arbeitszeit: {},
      VorgabenB: [],
      Einstellungen: {},
    });
    expect(dialogOffen()).toBe(false);
    expect(zeilen()[0]).toContain('Moritz Muster');
  });

  it('behält einen Wert, der nicht in der Auswahlliste steht', async () => {
    await oeffneErstes();

    expect(feldMitBeschriftung<HTMLSelectElement>(document.body, 'Tarif/Besoldung')!.value).toBe('Altwert');
  });

  it('speichert bei ungültigem JSON nicht', async () => {
    await oeffneErstes();
    setzeWert(await jsonFeld('Einstellungen'), '{kaputt');

    await klick(knopf('Profil speichern'));

    expect(api.updateAdminUserProfileDoc).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Bitte JSON-Fehler zuerst beheben.');
  });

  it('bleibt bei einem Speicherfehler offen und nennt ihn', async () => {
    api.updateAdminUserProfileDoc.mockRejectedValue(new Error('Profil ungültig'));
    await oeffneErstes();

    await klick(knopf('Profil speichern'));

    expect(dialogOffen()).toBe(true);
    expect(document.body.textContent).toContain('Profil ungültig');
    expect(knopf('Profil speichern').disabled).toBe(false);
  });

  it('setzt emailVerified erst nach Rückfrage', async () => {
    await oeffneErstes();

    api.confirm.mockResolvedValueOnce(false);
    await klick(knopf('false – umschalten'));
    expect(api.setAdminEmailVerified).not.toHaveBeenCalled();

    await klick(knopf('false – umschalten'));
    expect(api.setAdminEmailVerified).toHaveBeenCalledWith(USER_ID, true);
    expect(knopf('true ✓')).toBeDefined();
  });

  it('entfernt einen Passkey erst nach Rückfrage', async () => {
    await oeffneErstes();
    expect(document.body.textContent).toContain('Handy …12345678');

    api.confirm.mockResolvedValueOnce(false);
    await klick(symbolKnopf('Passkey löschen'));
    expect(api.deleteAdminPasskey).not.toHaveBeenCalled();

    await klick(symbolKnopf('Passkey löschen'));
    expect(api.deleteAdminPasskey).toHaveBeenCalledWith(USER_ID, 'cred-12345678');
    expect(document.body.textContent).toContain('Keine Passkeys');
  });

  it('meldet Fehler der Benutzer-Aktionen im Dialog', async () => {
    api.setAdminEmailVerified.mockRejectedValue(new Error('Nicht erlaubt'));
    api.deleteAdminPasskey.mockRejectedValue(new Error('Passkey gesperrt'));
    await oeffneErstes();

    await klick(knopf('false – umschalten'));
    expect(document.body.textContent).toContain('Nicht erlaubt');

    await klick(symbolKnopf('Passkey löschen'));
    expect(document.body.textContent).toContain('Passkey gesperrt');
  });

  it('bleibt bedienbar, wenn die Benutzer-Daten nicht geladen werden können', async () => {
    api.fetchAdminPasskeys.mockRejectedValue(new Error('offline'));
    await oeffneErstes();

    expect(document.body.textContent).toContain('unbekannt');
    expect(document.body.textContent).toContain('Keine Passkeys');
  });
});

describe('AdminUserProfileEditor: späte Antwort', () => {
  it('mischt die Daten eines früher geöffneten Profils nicht in den nächsten Dialog', async () => {
    // happy-dom kennt `requestClose` nicht, das DB UX beim Schließen über einen Fußzeilen-Knopf aufruft.
    Object.assign(HTMLDialogElement.prototype, { requestClose: () => undefined });
    let liefere!: (wert: unknown[]) => void;
    api.fetchAdminPasskeys.mockImplementationOnce(() => new Promise(resolve => (liefere = resolve)));
    api.fetchAdminUserProfiles.mockResolvedValue({
      data: [max(), { ...erika(), User: 'b'.repeat(24) }],
      total: 2,
    });
    await zeige();
    const bearbeiten = () => [...document.querySelectorAll('tbody button')] as HTMLButtonElement[];

    await klick(bearbeiten()[0]);
    await klick(knopf('Schließen'));
    api.fetchAdminPasskeys.mockResolvedValue([]);
    await klick(bearbeiten()[1]);
    liefere([{ credentialId: 'fremd-12345678', name: 'Handy von Max' }]);
    await warte();

    expect(document.body.textContent).not.toContain('Handy von Max');
  });
});
