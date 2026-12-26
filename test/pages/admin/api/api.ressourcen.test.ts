import { beforeEach, describe, expect, it, vi } from 'bun:test';

const { mockFetchRetry, mockCreateSnackBar } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(
  () => ({ mockFetchRetry: vi.fn(), mockCreateSnackBar: vi.fn() }),
);

vi.mock('@/shared/api/FetchRetry', () => ({ FetchRetry: mockFetchRetry }));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: mockCreateSnackBar }));

const api = await import('@/pages/admin/api/api');

const mockSuccess = <T>(data: T): void => {
  mockFetchRetry.mockResolvedValueOnce({ success: true, data });
};
const mockError = (message: string): void => {
  mockFetchRetry.mockResolvedValueOnce({ success: false, message });
};

beforeEach(() => vi.clearAllMocks());

describe('Ressourcen, Profile und Server', () => {
  const pfade = () => mockFetchRetry.mock.calls.map(call => [call[0], call[2]]);

  it.each([
    ['fetchAdminStats', () => api.fetchAdminStats(), 'admin/stats', 'GET'],
    ['fetchAdminUserProfiles ohne Parameter', () => api.fetchAdminUserProfiles(), 'admin/user-profiles', 'GET'],
    [
      'fetchAdminUserProfiles mit Parametern',
      () => api.fetchAdminUserProfiles({ page: 2, limit: 20, userId: 'u1' }),
      'admin/user-profiles?page=2&limit=20&userId=u1',
      'GET',
    ],
    ['fetchAdminPasskeys', () => api.fetchAdminPasskeys('u1'), 'admin/users/u1/passkeys', 'GET'],
    ['fetchAdminUserEmailVerified', () => api.fetchAdminUserEmailVerified('u1'), 'admin/users/u1', 'GET'],
    [
      'fetchAdminResourceYears',
      () => api.fetchAdminResourceYears('nebengeld'),
      'admin/nebengeld?distinctJahr=1',
      'GET',
    ],
    ['fetchAdminResourceById', () => api.fetchAdminResourceById('nebengeld', 'n1'), 'admin/nebengeld/n1', 'GET'],
    ['fetchAdminHeap', () => api.fetchAdminHeap(30), 'admin/heap?days=30', 'GET'],
    ['triggerAdminHeapSnapshot', () => api.triggerAdminHeapSnapshot(), 'admin/heap', 'POST'],
    ['fetchAdminLogs ohne Filter', () => api.fetchAdminLogs(), 'admin/logs', 'GET'],
    [
      'fetchAdminLogs mit Filtern',
      () => api.fetchAdminLogs({ page: 1, limit: 5, adminId: 'a', action: 'x', from: 'v', to: 'b' }),
      'admin/logs?page=1&limit=5&adminId=a&action=x&from=v&to=b',
      'GET',
    ],
  ])('%s liest vom richtigen Pfad', async (_name, aufruf, pfad, methode) => {
    mockSuccess({ ok: true });

    expect(await (aufruf as () => Promise<unknown>)()).toEqual({ ok: true } as never);
    expect(pfade()).toEqual([[pfad, methode]]);
    expect(mockCreateSnackBar).not.toHaveBeenCalled();
  });

  it.each([
    ['updateAdminDoc', () => api.updateAdminDoc('nebengeld', 'n1', { a: 1 }), 'admin/nebengeld/n1', 'PUT'],
    ['deleteAdminDoc', () => api.deleteAdminDoc('nebengeld', 'n1'), 'admin/nebengeld/n1', 'DELETE'],
    ['updateAdminUserProfileDoc', () => api.updateAdminUserProfileDoc('p1', {}), 'admin/user-profiles/p1', 'PUT'],
    ['setAdminEmailVerified', () => api.setAdminEmailVerified('u1', true), 'admin/users/u1/email-verified', 'PATCH'],
    ['deleteAdminPasskey', () => api.deleteAdminPasskey('u1', 'c1'), 'admin/users/u1/passkeys/c1', 'DELETE'],
  ])('%s ändert und meldet Erfolg, bei Ablehnung nicht', async (_name, aufruf, pfad, methode) => {
    mockSuccess({});
    await (aufruf as () => Promise<unknown>)();

    expect(pfade()).toEqual([[pfad, methode]]);
    expect(mockCreateSnackBar).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));

    mockCreateSnackBar.mockClear();
    mockError('Nicht erlaubt');
    await expect((aufruf as () => Promise<unknown>)()).rejects.toThrow('Nicht erlaubt');
    expect(mockCreateSnackBar).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));
  });

  it('fetchAdminUserNameMap bildet Namen ab, ohne Namen die gekürzte Id', async () => {
    mockSuccess({
      data: [
        { User: 'u1', Pers: { Vorname: 'Max', Nachname: 'Muster' } },
        { User: 'abcdefgh12345678' },
        { Pers: { Vorname: 'ohne Benutzer' } },
      ],
    });

    expect(await api.fetchAdminUserNameMap()).toEqual({ u1: 'Max Muster', abcdefgh12345678: '…12345678' });
  });

  it('fetchAdminUserLoginMap bildet nur Benutzer mit Benutzernamen ab', async () => {
    mockSuccess([{ _id: 'u1', userName: 'mmuster' }, { _id: 'u2' }]);

    expect(await api.fetchAdminUserLoginMap()).toEqual({ u1: 'mmuster' });
  });
});
