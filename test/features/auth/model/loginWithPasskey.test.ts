import { beforeEach, describe, expect, it, vi } from 'bun:test';
import { registerHook } from '@/shared/lib/feature';

const {
  userLoginSuccessMock,
  setLoadingMock,
  clearLoadingMock,
  beginPasskeyLoginMock,
  finishPasskeyLoginMock,
  meMock,
  resetTokenStateMock,
  startAuthenticationMock,
  browserSupportsWebAuthnMock,
  hideMock,
} = vi.hoisted(() => ({
  userLoginSuccessMock: vi.fn(),
  setLoadingMock: vi.fn(),
  clearLoadingMock: vi.fn(),
  beginPasskeyLoginMock: vi.fn(),
  finishPasskeyLoginMock: vi.fn(),
  meMock: vi.fn(),
  resetTokenStateMock: vi.fn(),
  startAuthenticationMock: vi.fn(),
  browserSupportsWebAuthnMock: vi.fn(),
  hideMock: vi.fn(),
}));

registerHook('auth:login-success', userLoginSuccessMock);

vi.mock('@/shared/ui/button-loading/setLoading', () => ({
  default: setLoadingMock,
}));

vi.mock('@/shared/ui/button-loading/clearLoading', () => ({
  default: clearLoadingMock,
}));

vi.mock('@/shared/api/apiService', () => ({
  authApi: {
    beginPasskeyLogin: beginPasskeyLoginMock,
    finishPasskeyLogin: finishPasskeyLoginMock,
    me: meMock,
  },
}));

vi.mock('@/shared/api/token/tokenErneuern', () => ({
  resetTokenState: resetTokenStateMock,
}));

vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: browserSupportsWebAuthnMock,
  startAuthentication: startAuthenticationMock,
  WebAuthnError: class WebAuthnError extends Error {},
}));

vi.mock('@/shared/ui/modal/showModal', () => ({ schliesseModal: hideMock }));

import loginWithPasskey from '@/features/auth/model/loginWithPasskey';

function setupDom(userName = ''): HTMLDivElement {
  document.body.innerHTML = `
    <div id="modal-root">
      <input id="Benutzer" value="${userName}" />
    </div>
    <button id="btnLogin">Login</button>
    <div id="errorMessage"></div>
  `;

  const modal = document.querySelector<HTMLDivElement>('#modal-root');
  if (!modal) throw new Error('modal not found');
  return modal;
}

describe('loginWithPasskey', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.clearAllMocks();
    browserSupportsWebAuthnMock.mockReturnValue(true);
  });

  it('startet bei leerem Benutzernamen trotzdem die explizite Passkey-Abfrage', async () => {
    const modal = setupDom('');
    beginPasskeyLoginMock.mockResolvedValue({
      options: { challenge: 'challenge-1', rpId: 'localhost' },
      challengeToken: 'state-1',
    });
    startAuthenticationMock.mockResolvedValue({ id: 'passkey-cred-1' });
    finishPasskeyLoginMock.mockResolvedValue({ accessToken: 'access', refreshToken: 'refresh' });
    meMock.mockResolvedValue({ userName: 'otto', role: 'member', email: 'otto@deutschebahn.com', emailVerified: true });

    await loginWithPasskey(modal as never);

    expect(beginPasskeyLoginMock).toHaveBeenCalledWith(undefined);
    expect(startAuthenticationMock).toHaveBeenCalledWith({
      optionsJSON: { challenge: 'challenge-1', rpId: 'localhost' },
      useBrowserAutofill: false,
    });
    expect(finishPasskeyLoginMock).toHaveBeenCalledWith({ id: 'passkey-cred-1' }, 'state-1', undefined);
    expect(resetTokenStateMock).toHaveBeenCalledTimes(1);
    expect(userLoginSuccessMock).toHaveBeenCalledWith({
      username: 'otto',
      role: 'member',
      email: 'otto@deutschebahn.com',
      emailVerified: true,
    });
  });

  it('zeigt einen Hinweis wenn der Browser WebAuthn nicht unterstuetzt', async () => {
    const modal = setupDom('otto');
    browserSupportsWebAuthnMock.mockReturnValue(false);

    await loginWithPasskey(modal as never);

    expect(document.querySelector<HTMLDivElement>('#errorMessage')?.textContent).toBe(
      'Dieser Browser unterstützt keine Biometrie-Anmeldung.',
    );
    expect(beginPasskeyLoginMock).not.toHaveBeenCalled();
    expect(setLoadingMock).not.toHaveBeenCalled();
  });

  it('verwendet bei vorhandenem Benutzernamen den klassischen Passkey-Flow', async () => {
    const modal = setupDom('otto');
    beginPasskeyLoginMock.mockResolvedValue({
      options: { challenge: 'challenge-2', allowCredentials: [{ id: 'passkey-cred-1' }] },
      challengeToken: 'state-2',
      userName: 'otto',
    });
    startAuthenticationMock.mockResolvedValue({ id: 'passkey-cred-1' });
    finishPasskeyLoginMock.mockResolvedValue({ accessToken: 'access', refreshToken: 'refresh' });
    meMock.mockResolvedValue({ userName: 'otto', role: 'org-admin' });

    await loginWithPasskey(modal as never);

    expect(beginPasskeyLoginMock).toHaveBeenCalledWith('otto');
    expect(startAuthenticationMock).toHaveBeenCalledWith({
      optionsJSON: { challenge: 'challenge-2', allowCredentials: [{ id: 'passkey-cred-1' }] },
      useBrowserAutofill: false,
    });
    expect(finishPasskeyLoginMock).toHaveBeenCalledWith({ id: 'passkey-cred-1' }, 'state-2', 'otto');
  });

  it('nimmt den Namen aus der Serverantwort, nicht den eingetippten', async () => {
    const modal = setupDom('anderer');
    beginPasskeyLoginMock.mockResolvedValue({ options: { challenge: 'c' }, challengeToken: 's' });
    startAuthenticationMock.mockResolvedValue({ id: 'cred' });
    finishPasskeyLoginMock.mockResolvedValue({ user: { userName: 'otto' }, accessToken: 'a', refreshToken: 'r' });
    meMock.mockRejectedValue(new Error('offline'));

    await loginWithPasskey(modal as never);

    expect(userLoginSuccessMock.mock.calls[0][0]).toMatchObject({ username: 'otto' });
  });
});
