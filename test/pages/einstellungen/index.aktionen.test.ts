import { beforeEach, describe, expect, it, vi } from 'bun:test';

const mocks = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  taskRef: { fn: null as (() => void | Promise<void>) | null },
  api: {
    me: vi.fn(),
    getPasskeys: vi.fn(),
    deletePasskey: vi.fn(),
    resendVerificationEmail: vi.fn(),
  },
  confirm: vi.fn(),
  snackBar: vi.fn(),
  webAuthn: vi.fn(),
  emailStatus: vi.fn(),
  registerPasskey: vi.fn(),
  generateMaske: vi.fn(),
  ladeTeile: vi.fn(),
  autoSave: vi.fn(),
  saveDaten: vi.fn(),
  selectYear: vi.fn(),
  logout: vi.fn(),
  hilfe: vi.fn(),
  passwortAendern: vi.fn(),
  passwortPerPasskey: vi.fn(),
  ungespeichert: vi.fn(),
  sichere: vi.fn(),
}));

vi.mock('@/shared/lib/autosave/sichereVorVerlassen', () => ({
  hatUngespeichertes: mocks.ungespeichert,
  sichereVorVerlassen: mocks.sichere,
}));

vi.mock('@/shared/lib/lifecycle/bootstrap', () => ({
  registerAppStartTask: (task: () => void | Promise<void>) => {
    mocks.taskRef.fn ??= task;
  },
}));
vi.mock('@/shared/api/apiService', () => ({ authApi: mocks.api }));
vi.mock('@/shared/ui/dialog/confirmDialog', () => ({ confirmDialog: mocks.confirm }));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: mocks.snackBar }));
vi.mock('@simplewebauthn/browser', () => ({ browserSupportsWebAuthn: mocks.webAuthn }));
vi.mock('@/pages/einstellungen/model/emailStatusStore', () => ({ setEmailStatus: mocks.emailStatus }));
vi.mock('@/pages/einstellungen/model', () => ({
  generateEingabeMaskeEinstellungen: mocks.generateMaske,
  registerPasskey: mocks.registerPasskey,
}));
vi.mock('@/pages/einstellungen/ui', () => ({
  createModalChangePassword: mocks.passwortAendern,
  createModalPasskeySetPassword: mocks.passwortPerPasskey,
}));
vi.mock('@/shared/model/einstellungen/einstellungenTeile', () => ({ ladeEinstellungenTeile: mocks.ladeTeile }));
vi.mock('@/shared/lib/autosave/autoSave', () => ({ applyAutoSaveSettings: mocks.autoSave }));
vi.mock('@/shared/lib/ressource/saveDaten', () => ({ default: mocks.saveDaten }));
vi.mock('@/pages/einstellungen/model/selectYear', () => ({ default: mocks.selectYear }));
vi.mock('@/features/auth/model/logoutUser', () => ({ default: mocks.logout }));
vi.mock('@/widgets/help-modal/openHelpModal', () => ({ openHelpModal: mocks.hilfe }));
vi.mock('@/shared/model/period/changeMonatJahr', () => ({ default: vi.fn() }));

const { default: Storage } = await import('@/shared/lib/storage/Storage');
await import('@/pages/einstellungen');

const warte = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));
const el = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const knopf = (id: string): HTMLButtonElement => el<HTMLButtonElement>(id);
const meldungen = (): Array<{ message: string; status: string }> =>
  mocks.snackBar.mock.calls.map(call => call[0] as { message: string; status: string });
const passkeyNamen = (): Array<string | null> =>
  [...el('PasskeyList').querySelectorAll('strong')].map(titel => titel.textContent);

const passkey = (name: string, extra: Record<string, unknown> = {}) => ({
  credentialId: `id-${name}`,
  name,
  deviceType: 'multiDevice',
  backedUp: true,
  createdAt: '2026-01-10T12:00:00.000Z',
  ...extra,
});

async function starte({ angemeldet = true } = {}): Promise<void> {
  if (angemeldet) Storage.set('Benutzer', { _id: 'u1' });
  await mocks.taskRef.fn?.();
  await warte();
}

beforeEach(() => {
  vi.clearAllMocks();
  Storage.clear();
  document.body.innerHTML = `
    <form id="formSelectMonatJahr"></form>
    <form id="formEinstellungen"><button id="btnSaveEinstellungen" type="submit"></button></form>
    <input id="EmailAnzeige">
    <button id="btnResendVerificationEmail">Erneut senden</button>
    <button id="btnPasswortAEndern"></button>
    <button id="btnPasswortPerPasskey"></button>
    <button id="btnAddPasskeyInline"></button>
    <p id="PasskeyStatus" hidden></p>
    <div id="PasskeyList"></div>
    <span id="PasskeyAccordionCount"></span>
    <button id="btnLogout"></button>
    <button id="einstellungen-tab"></button>
    <button id="btnHelpEinstellungen"></button>`;
  mocks.api.me.mockResolvedValue({ email: 'test@example.org', emailVerified: true });
  mocks.api.getPasskeys.mockResolvedValue([]);
  mocks.api.deletePasskey.mockResolvedValue(undefined);
  mocks.api.resendVerificationEmail.mockResolvedValue(undefined);
  mocks.webAuthn.mockReturnValue(true);
  mocks.confirm.mockResolvedValue(true);
  mocks.registerPasskey.mockResolvedValue(true);
  mocks.ungespeichert.mockReturnValue(false);
  mocks.sichere.mockResolvedValue(true);
});

describe('pages/einstellungen: ungespeicherte Änderungen', () => {
  const absenden = (): void => {
    el('formSelectMonatJahr').dispatchEvent(new Event('submit', { cancelable: true }));
  };
  const zeitraum = (jahr: string): void => {
    el('formSelectMonatJahr').innerHTML =
      `<select id="Monat"><option value="1">1</option><option value="12">12</option></select>
      <input id="Jahr" value="${jahr}" />`;
    Storage.set('Jahr', 2026);
    Storage.set('Monat', 12);
  };

  it('meldet erst ab, wenn die Änderungen gesichert oder verworfen sind', async () => {
    await starte();
    mocks.ungespeichert.mockReturnValue(true);
    mocks.sichere.mockResolvedValue(false);

    knopf('btnLogout').click();
    expect(knopf('btnLogout').disabled).toBe(true);
    await warte();
    expect(mocks.sichere).toHaveBeenCalledWith('abmelden');
    expect(mocks.logout).not.toHaveBeenCalled();
    expect(knopf('btnLogout').disabled).toBe(false);

    mocks.sichere.mockResolvedValue(true);
    knopf('btnLogout').click();
    await warte();
    expect(mocks.logout).toHaveBeenCalledWith({ reason: 'manual' });
  });

  it('wechselt das Jahr erst nach dem Sichern', async () => {
    await starte();
    zeitraum('2027');
    mocks.ungespeichert.mockReturnValue(true);
    let fertig: (weiter: boolean) => void = () => {};
    mocks.sichere.mockReturnValue(new Promise<boolean>(resolve => (fertig = resolve)));

    absenden();
    await warte();
    expect(mocks.sichere).toHaveBeenCalledWith('wechseln');
    expect(mocks.selectYear).not.toHaveBeenCalled();

    fertig(true);
    await warte();
    expect(mocks.selectYear).toHaveBeenCalledWith(undefined, 2027);
  });

  it('stellt nach Abbruch die geladenen Felder wieder her', async () => {
    await starte();
    zeitraum('2027');
    mocks.ungespeichert.mockReturnValue(true);
    mocks.sichere.mockResolvedValue(false);

    absenden();
    await warte();

    expect(mocks.selectYear).not.toHaveBeenCalled();
    expect(el<HTMLInputElement>('Jahr').value).toBe('2026');
    expect(el<HTMLSelectElement>('Monat').value).toBe('12');
  });

  it('fragt ohne Jahreswechsel nichts', async () => {
    await starte();
    zeitraum('2026');
    mocks.ungespeichert.mockReturnValue(true);

    absenden();

    expect(mocks.sichere).not.toHaveBeenCalled();
    expect(mocks.selectYear).toHaveBeenCalledTimes(1);
  });
});

describe('pages/einstellungen: Start und Knöpfe', () => {
  it('verbindet die Knöpfe und Formulare mit ihren Aktionen', async () => {
    await starte();

    knopf('btnPasswortAEndern').click();
    knopf('btnPasswortPerPasskey').hidden = false;
    knopf('btnPasswortPerPasskey').click();
    knopf('btnLogout').click();
    knopf('btnHelpEinstellungen').click();
    el('formSelectMonatJahr').dispatchEvent(new Event('submit', { cancelable: true }));
    const submit = new Event('submit', { cancelable: true });
    el('formEinstellungen').dispatchEvent(submit);

    expect(mocks.passwortAendern).toHaveBeenCalledTimes(1);
    expect(mocks.passwortPerPasskey).toHaveBeenCalledTimes(1);
    expect(mocks.logout).toHaveBeenCalledWith({ reason: 'manual' });
    expect(mocks.hilfe).toHaveBeenCalledWith('tab.einstellungen');
    expect(mocks.selectYear).toHaveBeenCalledTimes(1);
    expect(submit.defaultPrevented).toBe(true);
    expect(mocks.saveDaten).toHaveBeenCalledWith(knopf('btnSaveEinstellungen'));
  });

  it('füllt mit gespeicherten Vorgaben die Maske und übernimmt die AutoSave-Einstellungen', async () => {
    Storage.set('VorgabenU', { Einstellungen: { autoSaveEnabled: false } });
    await starte();

    expect(mocks.generateMaske).toHaveBeenCalledTimes(1);
    expect(mocks.autoSave).toHaveBeenCalledWith({ autoSaveEnabled: false });
    expect(mocks.ladeTeile).not.toHaveBeenCalled();
  });

  it('lädt ohne Vorgaben nur die Teile und fragt ohne Anmeldung nichts beim Server ab', async () => {
    await starte({ angemeldet: false });
    knopf('einstellungen-tab').click();

    expect(mocks.ladeTeile).toHaveBeenCalledTimes(1);
    expect(mocks.generateMaske).not.toHaveBeenCalled();
    expect(mocks.api.me).not.toHaveBeenCalled();
    expect(mocks.api.getPasskeys).not.toHaveBeenCalled();
  });

  it('lädt E-Mail und Biometrie beim Öffnen des Tabs erneut', async () => {
    await starte();
    knopf('einstellungen-tab').click();
    await warte();

    expect(mocks.api.me).toHaveBeenCalledTimes(2);
    expect(mocks.api.getPasskeys).toHaveBeenCalledTimes(2);
  });
});

describe('pages/einstellungen: E-Mail-Status', () => {
  it('zeigt eine bestätigte Adresse ohne Versandknopf', async () => {
    await starte();

    expect(el<HTMLInputElement>('EmailAnzeige').value).toBe('test@example.org');
    expect(Storage.get<string>('BenutzerEmail', true)).toBe('test@example.org');
    expect(knopf('btnResendVerificationEmail').hidden).toBe(true);
    expect(mocks.emailStatus).toHaveBeenLastCalledWith({ text: 'E-Mail ist verifiziert.', icon: 'check' });
  });

  it('bietet bei unbestätigter Adresse den Versand an', async () => {
    mocks.api.me.mockResolvedValue({ email: 'test@example.org', emailVerified: false });
    await starte();

    expect(knopf('btnResendVerificationEmail').hidden).toBe(false);
    expect(knopf('btnResendVerificationEmail').disabled).toBe(false);
    expect(mocks.emailStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: 'E-Mail ist noch nicht verifiziert.' }),
    );
  });

  it('behält ohne Server die gespeicherte Adresse und meldet den Status als nicht verfügbar', async () => {
    Storage.set('BenutzerEmail', 'alt@example.org');
    mocks.api.me.mockRejectedValue(new Error('offline'));
    await starte();

    expect(el<HTMLInputElement>('EmailAnzeige').value).toBe('alt@example.org');
    expect(knopf('btnResendVerificationEmail').hidden).toBe(true);
    expect(mocks.emailStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: 'E-Mail aktuell nicht verfügbar.' }),
    );
  });

  it('versendet die Verifizierungs-Mail und stellt den Knopftext wieder her', async () => {
    mocks.api.me.mockResolvedValue({ email: 'test@example.org', emailVerified: false });
    await starte();

    knopf('btnResendVerificationEmail').click();
    await warte();

    expect(mocks.api.resendVerificationEmail).toHaveBeenCalledWith('test@example.org');
    expect(meldungen().at(-1)?.status).toBe('info');
    expect(knopf('btnResendVerificationEmail').textContent).toBe('Erneut senden');
    expect(knopf('btnResendVerificationEmail').disabled).toBe(false);
  });

  it('meldet einen fehlgeschlagenen Versand', async () => {
    mocks.api.me.mockResolvedValue({ email: 'test@example.org', emailVerified: false });
    mocks.api.resendVerificationEmail.mockRejectedValue(new Error('Zu viele Versuche'));
    await starte();

    knopf('btnResendVerificationEmail').click();
    await warte();

    expect(meldungen().at(-1)).toMatchObject({ message: 'Zu viele Versuche', status: 'danger' });
    expect(knopf('btnResendVerificationEmail').textContent).toBe('Erneut senden');
  });

  it('versendet ohne Adresse nichts', async () => {
    mocks.api.me.mockResolvedValue({ email: 'test@example.org', emailVerified: false });
    await starte();
    el<HTMLInputElement>('EmailAnzeige').value = '   ';

    knopf('btnResendVerificationEmail').click();
    await warte();

    expect(mocks.api.resendVerificationEmail).not.toHaveBeenCalled();
    expect(meldungen().at(-1)?.status).toBe('warning');
  });
});

describe('pages/einstellungen: Biometrie', () => {
  it('zeigt ohne Eintrag die Einrichtung an', async () => {
    await starte();

    expect(el('PasskeyStatus').textContent).toBe('Noch keine Biometrie eingerichtet.');
    expect(el('PasskeyStatus').hidden).toBe(false);
    expect(knopf('btnAddPasskeyInline').textContent).toBe('Biometrie einrichten');
    expect(knopf('btnAddPasskeyInline').disabled).toBe(false);
    expect(knopf('btnPasswortPerPasskey').hidden).toBe(true);
    expect(el('PasskeyAccordionCount').textContent).toBe('0');
  });

  it('listet die zuletzt genutzte Anmeldung zuerst', async () => {
    mocks.api.getPasskeys.mockResolvedValue([
      passkey('Laptop', { deviceType: 'singleDevice', backedUp: false }),
      passkey('Handy', { lastUsedAt: '2026-05-02T12:00:00.000Z' }),
    ]);
    await starte();

    expect(passkeyNamen()).toEqual(['Handy', 'Laptop']);
    const [handy, laptop] = [...el('PasskeyList').children].map(eintrag => eintrag.textContent);
    expect(handy).toContain('Synchronisierte Biometrie');
    expect(handy).toContain('Zuletzt genutzt: 02.05.2026');
    expect(laptop).toContain('Gerätegebundene Biometrie');
    expect(laptop).toContain('Nur lokal');
    expect(laptop).toContain('Zuletzt genutzt: noch nie');
    expect(el('PasskeyStatus').textContent).toBe('2 Biometrie-Anmeldungen eingerichtet.');
    expect(knopf('btnAddPasskeyInline').textContent).toBe('Weitere Biometrie einrichten');
    expect(knopf('btnPasswortPerPasskey').hidden).toBe(false);
  });

  it('sperrt die Einrichtung ohne WebAuthn, nennt aber vorhandene Anmeldungen', async () => {
    mocks.webAuthn.mockReturnValue(false);
    mocks.api.getPasskeys.mockResolvedValue([passkey('Handy', { backedUp: false })]);
    await starte();

    expect(knopf('btnAddPasskeyInline').disabled).toBe(true);
    expect(knopf('btnPasswortPerPasskey').hidden).toBe(true);
    expect(el('PasskeyStatus').textContent).toBe(
      '1 Biometrie-Anmeldung auf anderen Geräten vorhanden. Einrichtung auf diesem Gerät nicht möglich.',
    );
    expect(el('PasskeyList').textContent).toContain('Mehrgeräte-Biometrie');
  });

  it('meldet, wenn der Status nicht geladen werden kann', async () => {
    mocks.api.getPasskeys.mockRejectedValue(new Error('offline'));
    await starte();

    expect(el('PasskeyStatus').textContent).toBe('Biometrie-Status konnte nicht geladen werden.');
    expect(el('PasskeyList').children).toHaveLength(0);
    expect(knopf('btnPasswortPerPasskey').hidden).toBe(true);
  });

  async function entferneErsten(): Promise<void> {
    mocks.api.getPasskeys.mockResolvedValueOnce([passkey('Handy')]).mockResolvedValue([]);
    await starte();
    el('PasskeyList').querySelector('button')?.click();
    await warte();
    await warte();
  }

  it('entfernt eine Anmeldung nach Rückfrage und lädt die Liste neu', async () => {
    await entferneErsten();

    expect(mocks.confirm).toHaveBeenCalledWith('Biometrie-Anmeldung „Handy“ wirklich entfernen?');
    expect(mocks.api.deletePasskey).toHaveBeenCalledWith('id-Handy');
    expect(passkeyNamen()).toEqual([]);
    expect(meldungen().at(-1)?.status).toBe('success');
  });

  it('entfernt nichts, wenn die Rückfrage verneint wird', async () => {
    mocks.confirm.mockResolvedValue(false);
    await entferneErsten();

    expect(mocks.api.deletePasskey).not.toHaveBeenCalled();
    expect(passkeyNamen()).toEqual(['Handy']);
  });

  it('meldet, wenn das Entfernen scheitert', async () => {
    mocks.api.deletePasskey.mockRejectedValue(new Error('Server nicht erreichbar'));
    await entferneErsten();

    expect(meldungen().at(-1)).toMatchObject({ message: 'Server nicht erreichbar', status: 'danger' });
    expect(passkeyNamen()).toEqual(['Handy']);
  });

  it('lädt die Liste nach erfolgreicher Einrichtung neu', async () => {
    await starte();
    mocks.api.getPasskeys.mockResolvedValue([passkey('Neu')]);

    knopf('btnAddPasskeyInline').click();
    await warte();

    expect(passkeyNamen()).toEqual(['Neu']);
    expect(el('PasskeyStatus').textContent).toBe('1 Biometrie-Anmeldung eingerichtet.');
  });

  it('lädt nach abgebrochener Einrichtung nichts neu', async () => {
    mocks.registerPasskey.mockResolvedValue(false);
    await starte();

    knopf('btnAddPasskeyInline').click();
    await warte();

    expect(mocks.api.getPasskeys).toHaveBeenCalledTimes(1);
  });
});
