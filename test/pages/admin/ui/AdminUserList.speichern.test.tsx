import { beforeEach, describe, expect, it, vi } from 'bun:test';
import { render } from '@test/reactRender';

import { Role } from '@otto-kirchheim/nebengeld-shared';
import type { AdminUserRow } from '@/pages/admin/api/api';

const mocks = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  fetchAdminUsers: vi.fn(),
  updateUserRole: vi.fn(),
  updateUserScopes: vi.fn(),
  getUserCookie: vi.fn(),
  scopeModal: vi.fn(),
  snackBar: vi.fn(),
}));

vi.mock('@/pages/admin/api/api', () => ({
  fetchAdminUsers: mocks.fetchAdminUsers,
  updateUserRole: mocks.updateUserRole,
  updateUserOe: vi.fn(),
  updateUserScopes: mocks.updateUserScopes,
  deleteUser: vi.fn(),
  issueVerificationLink: vi.fn(),
  issuePasswordResetLink: vi.fn(),
}));
vi.mock('@/shared/api/token/decodeAccessToken', () => ({ getUserCookie: mocks.getUserCookie }));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: mocks.snackBar }));
vi.mock('@/pages/admin/ui/createAdminUserScopeModal', () => ({ default: mocks.scopeModal }));
vi.mock('@/pages/admin/ui/createAdminBulkEditModal', () => ({ default: vi.fn() }));
vi.mock('@/pages/admin/ui/createAdminUserPasswordModal', () => ({ default: vi.fn() }));
vi.mock('@/pages/admin/ui/createAdminUserLinksModal', () => ({ default: vi.fn() }));
vi.mock('@/pages/admin/model/actAs', () => ({ loadUserDataForAdminSelection: vi.fn() }));

const { AdminUserList } = await import('@/pages/admin/ui/AdminUserList');

const ziel = (werte: Partial<AdminUserRow> = {}): AdminUserRow => ({
  _id: 'u1',
  userName: 'kollege',
  email: 'kollege@deutschebahn.com',
  emailVerified: true,
  fullName: 'User Eins',
  role: Role.TEAM_ADMIN,
  oe: ['I', 'NVT'],
  betrieb: '',
  adminForTeamOes: ['I.NVT 111'],
  adminForOrganizationOes: [],
  adminForStuetzpunkte: [],
  canEditVorgabenGeld: false,
  canEditProfileTemplates: true,
  canEditOwnTeamTemplatesOnly: true,
  canCreateFormularVorlagen: false,
  canEditFormularVorlagen: false,
  ...werte,
});

const warte = () => new Promise(resolve => setTimeout(resolve, 10));

/** Öffnet die Karte, ändert den Bearbeitungsstand über den Dialog und speichert. */
async function speichere(rolle: Role, patch: Record<string, unknown>): Promise<void> {
  mocks.getUserCookie.mockReturnValue({ userName: 'admin', role: rolle });
  const container = document.createElement('div');
  document.body.appendChild(container);
  render(<AdminUserList isSuperAdmin={rolle === Role.SUPER_ADMIN} />, container);
  for (let versuch = 0; versuch < 100 && !container.textContent?.includes('User Eins'); versuch++) await warte();

  container.querySelector<HTMLElement>('.admin-user-card__kopf')!.click();
  await warte();
  const knopf = (text: string) =>
    [...container.querySelectorAll('button')].find(b => b.textContent?.trim().endsWith(text))!;
  knopf('Bearbeiten').click();
  const aendere = mocks.scopeModal.mock.calls[0][3] as (werte: Record<string, unknown>) => void;
  aendere(patch);
  await warte();
  knopf('Speichern').click();
  await warte();
}

describe('AdminUserList: Speichern', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
    mocks.fetchAdminUsers.mockResolvedValue([ziel()]);
    mocks.updateUserRole.mockResolvedValue(undefined);
    mocks.updateUserScopes.mockResolvedValue(undefined);
  });

  it('Org-Admin schickt nur die Zuständigkeiten, keine Rechte-Flags', async () => {
    await speichere(Role.ORG_ADMIN, { adminForTeamOes: ['I.NVT 222'] });

    expect(mocks.updateUserScopes).toHaveBeenCalledWith('u1', {
      adminForTeamOes: ['I.NVT 222'],
      adminForOrganizationOes: [],
      adminForStuetzpunkte: [],
    });
  });

  it('beim Herabstufen auf Mitglied folgt kein Zuständigkeiten-Aufruf', async () => {
    await speichere(Role.SUPER_ADMIN, { role: Role.MEMBER, adminForTeamOes: [] });

    expect(mocks.updateUserRole).toHaveBeenCalledWith('u1', Role.MEMBER);
    expect(mocks.updateUserScopes).not.toHaveBeenCalled();
  });

  it('beim Befördern eines Mitglieds kommen Altwerte am Konto nicht zurück', async () => {
    mocks.fetchAdminUsers.mockResolvedValue([ziel({ role: Role.MEMBER })]);

    await speichere(Role.SUPER_ADMIN, { role: Role.TEAM_ADMIN });

    expect(mocks.updateUserRole).toHaveBeenCalledWith('u1', Role.TEAM_ADMIN);
    expect(mocks.updateUserScopes).not.toHaveBeenCalled();
  });

  it('zeigt einen Fehler an und lädt neu, statt still zu scheitern', async () => {
    mocks.updateUserScopes.mockRejectedValue(new Error('Keine Berechtigung <x>'));

    await speichere(Role.ORG_ADMIN, { adminForTeamOes: ['I.NVT 222'] });

    expect(mocks.snackBar).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error', message: expect.stringContaining('Keine Berechtigung &lt;x&gt;') }),
    );
    expect(mocks.fetchAdminUsers).toHaveBeenCalledTimes(2);
  });
});
