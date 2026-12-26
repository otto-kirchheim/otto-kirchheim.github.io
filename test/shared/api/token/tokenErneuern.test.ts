import { beforeEach, describe, expect, it, vi } from 'bun:test';

// --- Hoisted mocks ---
const { mockRefreshToken, mockCreateSnackBar, mockAuthFailureHandler } = (
  vi as typeof vi & { hoisted: <T>(factory: () => T) => T }
).hoisted(() => ({
  mockRefreshToken: vi.fn(),
  mockCreateSnackBar: vi.fn(),
  mockAuthFailureHandler: vi.fn(),
}));

vi.mock('@/shared/api/apiService', () => ({
  authApi: { refreshToken: mockRefreshToken },
}));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: mockCreateSnackBar }));

import tokenErneuern, { bestaetigeRefresh, resetTokenState } from '@/shared/api/token/tokenErneuern';
import RefreshAbgelehntError from '@/shared/api/token/RefreshAbgelehntError';
import { registerHook, clearAllHooks } from '@/shared/lib/feature';

describe('tokenErneuern', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAllHooks();
    resetTokenState();
    registerHook('auth:failure', mockAuthFailureHandler);
  });

  it('ruft authApi.refreshToken() auf bei erfolgreichem Refresh', async () => {
    mockRefreshToken.mockResolvedValue(undefined);

    await tokenErneuern(0);
    expect(mockRefreshToken).toHaveBeenCalledTimes(1);
  });

  it('wirft Fehler nach zu vielen Retries (retry > 2)', async () => {
    await expect(tokenErneuern(3)).rejects.toThrow('Zu viele Token-Refresh-Versuche');
    expect(mockAuthFailureHandler).toHaveBeenCalled();
    expect(mockCreateSnackBar).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
  });

  it('meldet ab, wenn der Server das Refresh-Token ablehnt', async () => {
    mockRefreshToken.mockImplementation(async () => {
      throw new RefreshAbgelehntError('abgelehnt');
    });

    await expect(tokenErneuern(0)).rejects.toThrow('Fehler bei Token erneuerung');
    expect(mockAuthFailureHandler).toHaveBeenCalled();
    expect(mockCreateSnackBar).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
  });

  it('meldet bei einem Netzfehler nicht ab und versucht es spaeter erneut', async () => {
    mockRefreshToken.mockImplementationOnce(async () => {
      throw new Error('Network error');
    });

    await expect(tokenErneuern(0)).rejects.toThrow('Fehler bei Token erneuerung');
    expect(mockAuthFailureHandler).not.toHaveBeenCalled();

    mockRefreshToken.mockResolvedValue(undefined);
    await tokenErneuern(0);
    expect(mockRefreshToken).toHaveBeenCalledTimes(2);
  });

  it('zaehlt nach einer erfolgreichen Anfrage wieder von vorn', async () => {
    mockRefreshToken.mockResolvedValue(undefined);

    for (let i = 0; i < 5; i++) {
      await tokenErneuern(0);
      bestaetigeRefresh();
    }

    expect(mockRefreshToken).toHaveBeenCalledTimes(5);
    expect(mockAuthFailureHandler).not.toHaveBeenCalled();
  });

  it('wirft Fehler wenn REFRESHED-Zähler überschritten', async () => {
    mockRefreshToken.mockResolvedValue(undefined);

    // 3 erfolgreiche Refreshes
    await tokenErneuern(0);
    await tokenErneuern(0);
    await tokenErneuern(0);

    // 4. Versuch sollte fehlschlagen (REFRESHED > 2)
    await expect(tokenErneuern(0)).rejects.toThrow('Zu viele Token-Refresh-Versuche');
    expect(mockAuthFailureHandler).toHaveBeenCalled();
  });
});
