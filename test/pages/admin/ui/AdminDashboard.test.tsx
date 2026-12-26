import { beforeEach, describe, expect, it, vi } from 'bun:test';
import '@/app/features';
import { Role } from '@otto-kirchheim/nebengeld-shared';
import { feldMitBeschriftung, render, setzeWert } from '@test/reactRender';

const api = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  fetchAdminStats: vi.fn(),
  fetchAdminHeap: vi.fn(),
  triggerAdminHeapSnapshot: vi.fn(),
}));

vi.mock('@/pages/admin/api/api', () => api);

const { AdminDashboard } = await import('@/pages/admin/ui/AdminDashboard');
const { ladeAdminFeatures } = await import('@/pages/admin/adminFeatures');
await ladeAdminFeatures();

const statistik = ({ profile = 8 } = {}) => ({
  users: { total: 8, active30d: 5, byRole: { [Role.MEMBER]: 6, [Role.SUPER_ADMIN]: 2 } },
  profiles: { total: profile },
  templates: { total: 3, active: 2, inactive: 1 },
  adminActivity: { logsLast7d: 17 },
  auth: { newUsersLast7d: 1, emailVerified: 7, passkeyUsers: 4 },
  resources: {
    bereitschaftseinsaetze: 11,
    bereitschaftszeitraeume: 12,
    einsatzwechseltaetigkeiten: 13,
    nebengeld: 14,
    entgeltausgleich: 15,
  },
  growth: {
    bereitschaftseinsaetzeLast7d: 0,
    bereitschaftszeitraeumeLast7d: 0,
    ewtLast7d: 3,
    nebengeldLast7d: 0,
    entgeltausgleichLast7d: 0,
  },
});
const punkt = (stunde: number, extra: Record<string, unknown> = {}) => ({
  timestamp: `2026-03-02T${String(stunde).padStart(2, '0')}:00:00.000Z`,
  heapUsed: 100 + stunde,
  heapTotal: 200,
  rss: 300,
  external: 5,
  uptime: 7200,
  eventLoopDelay: 2,
  event: 'periodic',
  environment: 'homeserver',
  sessionId: 's1',
  ...extra,
});
const speicher = (history = [punkt(1), punkt(2)]) => ({
  current: { heapUsed: 120, heapTotal: 200, rss: 310, external: 6, uptime: 172_800, environment: 'homeserver' },
  history,
});

const warte = async (): Promise<void> => {
  for (let runde = 0; runde < 3; runde++) await new Promise(resolve => setTimeout(resolve, 0));
};
const text = (): string => document.body.textContent ?? '';
const knopf = (inhalt: string): HTMLButtonElement =>
  [...document.querySelectorAll('button')].find(b => b.textContent?.includes(inhalt))!;
const linien = (): number => document.querySelectorAll('polyline').length;

async function klick(element: HTMLElement): Promise<void> {
  element.click();
  await warte();
}

async function zeige(): Promise<void> {
  const container = document.createElement('div');
  document.body.append(container);
  render(<AdminDashboard />, container);
  await warte();
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
  api.fetchAdminStats.mockResolvedValue(statistik());
  api.fetchAdminHeap.mockResolvedValue(speicher());
  api.triggerAdminHeapSnapshot.mockResolvedValue(undefined);
});

describe('AdminDashboard: Kennzahlen', () => {
  it('zeigt Benutzer, Rollen, Bestand mit Zuwachs und Laufzeit', async () => {
    await zeige();

    expect(text()).toContain('Aktiv (30T): 5 · Profile vollständig ✓');
    expect(text()).toContain('Aktiv: 2 · Inaktiv: 1');
    expect(text()).toContain('Mitglied6');
    expect(text()).toContain('Super-Admin2');
    expect(text()).toContain('Einsatzwechseltätigkeiten+313');
    expect(text()).toContain('Nebengeld-Einträge14');
    expect(text()).toContain('Passkey-Nutzer4');
    expect(text()).toContain('2.0Tage');
  });

  it('weist auf fehlende Profile hin', async () => {
    api.fetchAdminStats.mockResolvedValue(statistik({ profile: 6 }));
    await zeige();

    expect(text()).toContain('2 Profile fehlen!');
  });

  it('meldet einen Ladefehler und lädt auf Wunsch neu', async () => {
    api.fetchAdminStats.mockRejectedValueOnce(new Error('Server nicht erreichbar'));
    await zeige();
    expect(text()).toContain('Server nicht erreichbar');

    await klick(knopf('Neu laden'));

    expect(text()).toContain('Rollenverteilung');
  });

  it('lädt mit „Aktualisieren“ beide Quellen neu', async () => {
    await zeige();

    const unten = [...document.querySelectorAll<HTMLButtonElement>('.admin-rechts button')][0];
    await klick(unten);

    expect(api.fetchAdminStats).toHaveBeenCalledTimes(2);
    expect(api.fetchAdminHeap).toHaveBeenCalledTimes(2);
  });
});

describe('AdminDashboard: Speicherverlauf', () => {
  it('zeigt aktuelle Werte und eine Kurve je Umgebung und Serverlauf', async () => {
    api.fetchAdminHeap.mockResolvedValue(
      speicher([
        punkt(1, { environment: 'gcp', event: 'startup' }),
        punkt(2, { environment: 'gcp' }),
        punkt(3, { environment: 'gcp', sessionId: 's2', event: 'startup' }),
        punkt(4),
        punkt(5, { event: 'shutdown' }),
      ]),
    );
    await zeige();

    expect(text()).toContain('Heap 120/200 MB');
    expect(text()).toContain('Loop 2 ms · Uptime 2 Std.');
    expect(text()).toContain('105 MB');
    // Zwei GCP-Laeufe und ein HomeServer-Lauf, je eine Heap- und eine RSS-Linie.
    expect(linien()).toBe(6);

    feldGcp().click();
    await warte();

    expect(linien()).toBe(2);
  });

  const feldGcp = (): HTMLInputElement =>
    [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(box =>
      box.closest('label')?.textContent?.includes('GCP'),
    )!;

  it('meldet fehlende Verlaufsdaten', async () => {
    api.fetchAdminHeap.mockResolvedValue(speicher([punkt(1)]));
    await zeige();

    expect(text()).toContain('Noch keine Verlaufsdaten');
  });

  it('lädt für einen anderen Zeitraum neu', async () => {
    await zeige();

    const auswahl = feldMitBeschriftung<HTMLSelectElement>(document.body, 'Zeitraum des Memory-Verlaufs')!;
    setzeWert(auswahl, '30');
    auswahl.dispatchEvent(new Event('change', { bubbles: true }));
    await warte();

    expect(api.fetchAdminHeap).toHaveBeenLastCalledWith(30);
  });

  it('speichert einen Snapshot und lädt danach neu', async () => {
    await zeige();

    await klick(knopf('Manuellen Heap-Snapshot'));

    expect(api.triggerAdminHeapSnapshot).toHaveBeenCalledTimes(1);
    expect(api.fetchAdminHeap).toHaveBeenCalledTimes(2);
  });

  it('blättert durch die Ereignisse, neueste zuerst', async () => {
    api.fetchAdminHeap.mockResolvedValue(speicher(Array.from({ length: 12 }, (_, i) => punkt(i + 1))));
    await zeige();
    const ereignisse = (): number => document.querySelectorAll('.heap-ereignis').length;

    expect(text()).toContain('Ereignisse (12):');
    expect(ereignisse()).toBe(10);
    expect(document.querySelector('.heap-ereignis')?.textContent).toContain('112 MB Heap');

    await klick(knopf('Nächste Seite'));
    expect(ereignisse()).toBe(2);
    expect(text()).toContain('2 / 2');

    await klick(knopf('Vorherige Seite'));
    expect(ereignisse()).toBe(10);
  });
});
