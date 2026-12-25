import { beforeEach, describe, expect, it, vi } from 'bun:test';

const { getMonatFromBZMock, getMonatFromBEMock, getMonatFromEWTMock, getMonatFromNMock } = (
  vi as typeof vi & { hoisted: <T>(factory: () => T) => T }
).hoisted(() => ({
  getMonatFromBZMock: vi.fn(),
  getMonatFromBEMock: vi.fn(),
  getMonatFromEWTMock: vi.fn(),
  getMonatFromNMock: vi.fn(),
}));

vi.mock('@/shared/lib/date/getMonatFromItem', () => ({ getMonatFromEWT: getMonatFromEWTMock }));
vi.mock('@/features/ber/model/monat', () => ({
  getMonatFromBZ: getMonatFromBZMock,
  getMonatFromBE: getMonatFromBEMock,
}));
vi.mock('@/features/ez/model/monat', () => ({ getMonatFromN: getMonatFromNMock }));

vi.mock('@/shared/lib/ressource/normalizeResourceRows', () => ({
  default: (rows: unknown) => (Array.isArray(rows) ? rows : []),
}));

import '@/app/features';
import { syncLoadedYearResources } from '@/app/session/loadUserDaten.sync';
import { default as Storage } from '@/shared/lib/storage/Storage';

const serverTimestamps = {
  VorgabenU: '2020-01-01T00:00:00.000Z',
  dataBZ: '2020-01-01T00:00:00.000Z',
  dataBE: '2020-01-01T00:00:00.000Z',
  dataE: '2020-01-01T00:00:00.000Z',
  dataN: '2020-01-01T00:00:00.000Z',
} as never;

const vorgabenU = { pers: { Vorname: 'Test' } } as never;

describe('syncLoadedYearResources – Bug 2: kein stale dataServer', () => {
  beforeEach(() => {
    Storage.clear();
    getMonatFromBZMock.mockReturnValue(4);
    getMonatFromBEMock.mockReturnValue(4);
    getMonatFromEWTMock.mockReturnValue(4);
    getMonatFromNMock.mockReturnValue(4);
  });

  it('setzt dataServer.X nur für Ressourcen mit echtem Konflikt im aktuellen Load', () => {
    const future = Date.now() + 1_000_000;

    // dataBZ: lokal == server (gleiche Länge) → KEIN Konflikt
    Storage.setWithTimestamp('dataBZ', [{ _id: 'bz1' }], future);
    // dataBE: lokal kürzer als server → Konflikt
    Storage.setWithTimestamp('dataBE', [{ _id: 'be1' }], future);

    const result = syncLoadedYearResources({
      vorgabenU,
      resources: {
        BZ: [{ _id: 'bz1' }] as never,
        BE: [{ _id: 'be1' }, { _id: 'be2' }] as never,
        EWT: [] as never,
        N: [] as never,
        EA: [] as never,
      },
      serverTimestamps,
    });

    // Regression-Guard für Bug 2: BZ darf NICHT im dataServer landen,
    // da es keinen BZ-Konflikt gibt und initialDataServer entfernt wurde.
    expect(result.dataServer.BZ).toBeUndefined();
    // BE hat einen echten Konflikt → muss gesetzt sein.
    expect(result.dataServer.BE).toBeDefined();
    expect(result.vorhanden.some(v => v.beschreibung === 'Bereitschaftseinsatz')).toBe(true);
    expect(result.vorhanden.some(v => v.beschreibung === 'Bereitschaftszeit')).toBe(false);
  });

  it('meldet keinen Konflikt für lokale Pending-New-Rows ohne _id (AutoSave-Timer nie gefeuert)', () => {
    const future = Date.now() + 1_000_000;

    // Lokal: Server-Row + neue Zeile ohne _id (Fenster wurde vor Ablauf des AutoSave-Timers geschlossen)
    Storage.setWithTimestamp('dataBZ', [{ _id: 'bz1' }, { Beginn: '2026-07-01' }], future);

    const result = syncLoadedYearResources({
      vorgabenU,
      resources: { BZ: [{ _id: 'bz1' }] as never, BE: [] as never, EWT: [] as never, N: [] as never, EA: [] as never },
      serverTimestamps,
    });

    expect(result.vorhanden).toHaveLength(0);
    expect(Object.keys(result.dataServer)).toHaveLength(0);
    // Lokale Daten inkl. Pending-New-Row bleiben erhalten und landen im Tabellen-Load
    expect(result.rows.BZ).toHaveLength(2);
  });

  it('meldet keinen Konflikt für lokale Pending-New-Rows mit explizitem __localState-Marker', () => {
    const future = Date.now() + 1_000_000;

    Storage.setWithTimestamp('dataBZ', [{ _id: 'bz1' }, { Beginn: '2026-07-01', __localState: 'new' }], future);

    const result = syncLoadedYearResources({
      vorgabenU,
      resources: { BZ: [{ _id: 'bz1' }] as never, BE: [] as never, EWT: [] as never, N: [] as never, EA: [] as never },
      serverTimestamps,
    });

    expect(result.vorhanden).toHaveLength(0);
    expect(Object.keys(result.dataServer)).toHaveLength(0);
  });

  it('überschreibt lokale Pending-Modified-Rows nicht mit neuerem Server-Stand', () => {
    const past = Date.now() - 1_000_000;

    // Lokal älter als Server, aber mit ungesendeter Änderung markiert (__localState: 'modified')
    Storage.setWithTimestamp('dataBZ', [{ _id: 'bz1', bz: 'lokal-geaendert', __localState: 'modified' }], past);

    const result = syncLoadedYearResources({
      vorgabenU,
      resources: {
        BZ: [{ _id: 'bz1', bz: 'server-stand' }] as never,
        BE: [] as never,
        EWT: [] as never,
        N: [] as never,
        EA: [] as never,
      },
      serverTimestamps: {
        VorgabenU: '2020-01-01T00:00:00.000Z',
        dataBZ: new Date(Date.now() + 1_000_000).toISOString(),
        dataBE: '2020-01-01T00:00:00.000Z',
        dataE: '2020-01-01T00:00:00.000Z',
        dataN: '2020-01-01T00:00:00.000Z',
      } as never,
    });

    // Lokale (geänderte) Daten bleiben erhalten statt vom neueren Server-Stand überschrieben zu werden
    expect(((result.rows.BZ as unknown[])[0] as unknown as { bz: string }).bz).toBe('lokal-geaendert');
  });

  it('heilt unveränderte lokale Zeilen gegen neueren Serverinhalt, wenn eine andere Zeile derselben Ressource noch ungesynct ist', () => {
    const past = Date.now() - 1_000_000;
    const future = Date.now() + 1_000_000;

    // bz1: keine eigene Änderung, aber auf einem anderen Gerät inzwischen geändert (Server neuer).
    // bz2: ungesynchte Neuanlage auf diesem Gerät -- verhindert das Komplett-Überschreiben durch den
    // Server und zwingt den Ablauf in den Heal-Pfad statt in den "Server gewinnt ganz"-Zweig.
    Storage.setWithTimestamp(
      'dataBZ',
      [
        { _id: 'bz1', bz: 'alt-lokal', __localState: 'unchanged' },
        { bz: 'neu-lokal', __localState: 'new' },
      ],
      past,
    );

    const result = syncLoadedYearResources({
      vorgabenU,
      resources: {
        BZ: [{ _id: 'bz1', bz: 'neu-server' }] as never,
        BE: [] as never,
        EWT: [] as never,
        N: [] as never,
        EA: [] as never,
      },
      serverTimestamps: {
        VorgabenU: '2020-01-01T00:00:00.000Z',
        dataBZ: new Date(future).toISOString(),
        dataBE: '2020-01-01T00:00:00.000Z',
        dataE: '2020-01-01T00:00:00.000Z',
        dataN: '2020-01-01T00:00:00.000Z',
      } as never,
    });

    const rows = result.rows.BZ as unknown as { _id?: string; bz: string; __localState: string }[];
    const healed = rows.find(row => row._id === 'bz1');
    const pendingNew = rows.find(row => row.bz === 'neu-lokal');

    // bz1 wurde ohne Rückfrage auf den Serverinhalt angehoben -- dieses Gerät hatte an der Zeile
    // selbst nichts offen.
    expect(healed?.bz).toBe('neu-server');
    expect(healed?.__localState).toBe('unchanged');
    // Die ungesynchte Neuanlage bleibt unberührt und löst keinen falschen Konflikt aus (gleiche
    // effektive Zeilenanzahl: countByMonth zählt Pending-New-Rows nicht mit).
    expect(pendingNew).toBeDefined();
    expect(result.vorhanden).toHaveLength(0);

    // Heilung wird auch im Storage persistiert, nicht nur im Rückgabewert.
    const stored = Storage.get<{ _id?: string; bz: string }[]>('dataBZ', { check: true });
    expect(stored.find(row => row._id === 'bz1')?.bz).toBe('neu-server');
  });

  it('lässt eine lokal geänderte Zeile unberührt, auch wenn eine andere unveränderte Zeile derselben Ressource geheilt wird', () => {
    const past = Date.now() - 1_000_000;
    const future = Date.now() + 1_000_000;

    Storage.setWithTimestamp(
      'dataBZ',
      [
        { _id: 'bz1', bz: 'alt-lokal', __localState: 'unchanged' },
        { _id: 'bz2', bz: 'lokal-geaendert', __localState: 'modified' },
      ],
      past,
    );

    const result = syncLoadedYearResources({
      vorgabenU,
      resources: {
        BZ: [
          { _id: 'bz1', bz: 'neu-server' },
          { _id: 'bz2', bz: 'server-stand' },
        ] as never,
        BE: [] as never,
        EWT: [] as never,
        N: [] as never,
        EA: [] as never,
      },
      serverTimestamps: {
        VorgabenU: '2020-01-01T00:00:00.000Z',
        dataBZ: new Date(future).toISOString(),
        dataBE: '2020-01-01T00:00:00.000Z',
        dataE: '2020-01-01T00:00:00.000Z',
        dataN: '2020-01-01T00:00:00.000Z',
      } as never,
    });

    const rows = result.rows.BZ as unknown as { _id: string; bz: string }[];
    expect(rows.find(row => row._id === 'bz1')?.bz).toBe('neu-server');
    // Eigene offene Änderung bleibt unangetastet -- echter Konflikt, keine automatische Heilung.
    expect(rows.find(row => row._id === 'bz2')?.bz).toBe('lokal-geaendert');
  });
});

describe('syncLoadedYearResources – zeilenweiser Abgleich', () => {
  const baseServerTimestamps = {
    VorgabenU: '2020-01-01T00:00:00.000Z',
    dataBZ: '2020-01-01T00:00:00.000Z',
    dataBE: '2020-01-01T00:00:00.000Z',
    dataE: '2020-01-01T00:00:00.000Z',
    dataN: '2020-01-01T00:00:00.000Z',
  } as never;

  beforeEach(() => {
    Storage.clear();
    getMonatFromBZMock.mockReturnValue(4);
    getMonatFromBEMock.mockReturnValue(4);
    getMonatFromEWTMock.mockReturnValue(4);
    getMonatFromNMock.mockReturnValue(4);
  });

  const leereRessourcen = { BE: [], EWT: [], N: [], EA: [] } as never;

  it('erkennt Unterschiede bei GLEICHER Zeilenanzahl (andere Ids lokal und auf dem Server)', () => {
    const future = Date.now() + 1_000_000;
    Storage.setWithTimestamp(
      'dataBZ',
      [
        { _id: 'bz1', bz: 'a', __localState: 'unchanged' },
        { _id: 'bz-lokal', bz: 'b', __localState: 'unchanged' },
      ],
      future,
    );

    const result = syncLoadedYearResources({
      vorgabenU,
      resources: {
        BZ: [
          { _id: 'bz1', bz: 'a' },
          { _id: 'bz-server', bz: 'c' },
        ],
        ...(leereRessourcen as object),
      } as never,
      serverTimestamps: baseServerTimestamps,
    });

    expect(result.vorhanden).toHaveLength(1);
    expect(result.vorhanden[0]).toMatchObject({ monat: 4, lokal: 2, server: 2, nurLokal: 1, nurServer: 1 });
    expect(Object.keys(result.dataServer)).toContain('BZ');
  });

  it('meldet keinen Konflikt, wenn nur eine lokale Löschung offen ist', () => {
    const future = Date.now() + 1_000_000;
    Storage.setWithTimestamp(
      'dataBZ',
      [
        { _id: 'bz1', bz: 'a', __localState: 'unchanged' },
        { _id: 'bz2', bz: 'b', __localState: 'deleted' },
      ],
      future,
    );

    const result = syncLoadedYearResources({
      vorgabenU,
      resources: {
        BZ: [
          { _id: 'bz1', bz: 'a' },
          { _id: 'bz2', bz: 'b' },
        ],
        ...(leereRessourcen as object),
      } as never,
      serverTimestamps: baseServerTimestamps,
    });

    expect(result.vorhanden).toHaveLength(0);
  });

  it('übernimmt die Server-Id für eine lokal neue Zeile, die der Server schon hat (Antwort ging verloren)', () => {
    const future = Date.now() + 1_000_000;
    Storage.setWithTimestamp(
      'dataBZ',
      [
        { _id: 'bz1', bz: 'a', __localState: 'unchanged' },
        { bz: 'neu', __localState: 'new' },
      ],
      future,
    );

    const result = syncLoadedYearResources({
      vorgabenU,
      resources: {
        BZ: [
          { _id: 'bz1', bz: 'a' },
          { _id: 'bz2', bz: 'neu' },
        ],
        ...(leereRessourcen as object),
      } as never,
      serverTimestamps: baseServerTimestamps,
    });

    expect(result.vorhanden).toHaveLength(0);
    const rows = result.rows.BZ as unknown as { _id?: string; bz: string; __localState?: string }[];
    expect(rows).toHaveLength(2);
    expect(rows.find(row => row.bz === 'neu')).toMatchObject({ _id: 'bz2', __localState: 'unchanged' });
  });
});

describe('syncLoadedYearResources – Basisstand (__updatedAt) erkennt serverseitige Aenderungen', () => {
  const T1 = '2026-12-01T10:00:00.000Z';
  const T2 = '2026-12-02T10:00:00.000Z';
  const baseServerTimestamps = {
    VorgabenU: '2020-01-01T00:00:00.000Z',
    dataBZ: '2020-01-01T00:00:00.000Z',
    dataBE: '2020-01-01T00:00:00.000Z',
    dataE: '2020-01-01T00:00:00.000Z',
    dataN: '2020-01-01T00:00:00.000Z',
  } as never;
  const leereRessourcen = { BE: [], EWT: [], N: [], EA: [] } as never;

  beforeEach(() => {
    Storage.clear();
    getMonatFromBZMock.mockReturnValue(4);
    getMonatFromBEMock.mockReturnValue(4);
    getMonatFromEWTMock.mockReturnValue(4);
    getMonatFromNMock.mockReturnValue(4);
  });

  const sync = (local: unknown[], server: unknown[]) => {
    Storage.setWithTimestamp('dataBZ', local, Date.now() + 1_000_000);
    return syncLoadedYearResources({
      vorgabenU,
      resources: { BZ: server, ...(leereRessourcen as object) } as never,
      serverTimestamps: baseServerTimestamps,
    });
  };

  it('meldet eine lokal geaenderte Zeile, die der Server inzwischen anders hat, als Konflikt (geaendert)', () => {
    const result = sync(
      [{ _id: 'bz1', bz: 'lokal', __localState: 'modified', __updatedAt: T1 }],
      [{ _id: 'bz1', bz: 'anderes-geraet', __updatedAt: T2 }],
    );
    expect(result.vorhanden).toHaveLength(1);
    expect(result.vorhanden[0]).toMatchObject({ monat: 4, nurLokal: 0, nurServer: 0, geaendert: 1 });
    expect(Object.keys(result.dataServer)).toContain('BZ');
  });

  it('meldet eine lokal geloeschte Zeile, die der Server inzwischen anders hat, als Konflikt', () => {
    const result = sync(
      [{ _id: 'bz1', bz: 'alt', __localState: 'deleted', __updatedAt: T1 }],
      [{ _id: 'bz1', bz: 'geaendert', __updatedAt: T2 }],
    );
    expect(result.vorhanden).toHaveLength(1);
    expect(result.vorhanden[0]).toMatchObject({ geaendert: 1 });
  });

  it('meldet keinen Konflikt, wenn der Server denselben Stand hat wie der Basisstand', () => {
    const result = sync(
      [{ _id: 'bz1', bz: 'lokal', __localState: 'modified', __updatedAt: T1 }],
      [{ _id: 'bz1', bz: 'alt', __updatedAt: T1 }],
    );
    expect(result.vorhanden).toHaveLength(0);
  });

  it('meldet keinen Konflikt, wenn der Server neuer ist, aber denselben Inhalt hat (verlorene Antwort)', () => {
    const result = sync(
      [{ _id: 'bz1', bz: 'gleich', __localState: 'modified', __updatedAt: T1 }],
      [{ _id: 'bz1', bz: 'gleich', __updatedAt: T2 }],
    );
    expect(result.vorhanden).toHaveLength(0);
  });

  it('meldet bei Altbestand ohne Basisstand keinen Konflikt (kein Vergleich gegen die Geraeteuhr)', () => {
    const result = sync(
      [{ _id: 'bz1', bz: 'lokal', __localState: 'modified' }],
      [{ _id: 'bz1', bz: 'anderes-geraet', __updatedAt: T2 }],
    );
    expect(result.vorhanden).toHaveLength(0);
  });

  it('vergleicht Zeitpunkte, nicht Zeichenketten (gleicher Zeitpunkt, andere Schreibweise)', () => {
    const result = sync(
      [{ _id: 'bz1', bz: 'lokal', __localState: 'modified', __updatedAt: '2026-12-01T10:00:00.000Z' }],
      [{ _id: 'bz1', bz: 'alt', __updatedAt: '2026-12-01T10:00:00Z' }],
    );
    expect(result.vorhanden).toHaveLength(0);
  });

  it('traegt den Basisstand fuer unveraenderte Zeilen nach, deren Inhalt dem Server entspricht', () => {
    // Zeile 2 ist lokal geaendert (erzwingt den Abgleichpfad), Zeile 1 stammt aus Altbestand ohne Basisstand.
    const result = sync(
      [
        { _id: 'bz1', bz: 'a', __localState: 'unchanged' },
        { _id: 'bz2', bz: 'lokal', __localState: 'modified', __updatedAt: T1 },
      ],
      [
        { _id: 'bz1', bz: 'a', __updatedAt: T1 },
        { _id: 'bz2', bz: 'alt', __updatedAt: T1 },
      ],
    );
    const rows = result.rows.BZ as unknown as { _id: string; __updatedAt?: string }[];
    expect(rows.find(row => row._id === 'bz1')?.__updatedAt).toBe(T1);
  });

  it('erkennt eine Fehlerzeile (Ursprung modified) mit serverseitiger Aenderung als Konflikt', () => {
    const result = sync(
      [{ _id: 'bz1', bz: 'lokal', __errorMessage: 'abgelehnt', __errorState: 'modified', __updatedAt: T1 }],
      [{ _id: 'bz1', bz: 'anderes-geraet', __updatedAt: T2 }],
    );
    expect(result.vorhanden).toHaveLength(1);
    expect(result.vorhanden[0]).toMatchObject({ geaendert: 1 });
  });

  it('heilt eine veraltete unveraenderte Zeile, auch wenn die Zeitstempel gleich sind (anderes Geraet, danach eigener Save)', () => {
    // bz2 ist lokal geaendert (erzwingt den Abgleichpfad); bz1 hat ein anderes Geraet inzwischen geaendert, danach hat
    // dieses Geraet bz2 gespeichert -> lokaler und Server-Zeitstempel stimmen ueberein, "Server neuer" gilt nicht.
    const result = sync(
      [
        { _id: 'bz1', bz: 'alt', __localState: 'unchanged', __updatedAt: T1 },
        { _id: 'bz2', bz: 'lokal', __localState: 'modified', __updatedAt: T1 },
      ],
      [
        { _id: 'bz1', bz: 'neu-vom-anderen-geraet', __updatedAt: T2 },
        { _id: 'bz2', bz: 'alt', __updatedAt: T1 },
      ],
    );
    const rows = result.rows.BZ as unknown as { _id: string; bz: string; __updatedAt?: string }[];
    expect(rows.find(row => row._id === 'bz1')).toMatchObject({ bz: 'neu-vom-anderen-geraet', __updatedAt: T2 });
    expect(result.vorhanden).toHaveLength(0);
  });

  it('erneuert einen veralteten Basisstand bei inhaltsgleicher, unveraenderter Zeile', () => {
    const result = sync(
      [
        { _id: 'bz1', bz: 'a', __localState: 'unchanged', __updatedAt: T1 },
        { _id: 'bz2', bz: 'lokal', __localState: 'modified', __updatedAt: T1 },
      ],
      [
        { _id: 'bz1', bz: 'a', __updatedAt: T2 },
        { _id: 'bz2', bz: 'alt', __updatedAt: T1 },
      ],
    );
    const rows = result.rows.BZ as unknown as { _id: string; __updatedAt?: string }[];
    expect(rows.find(row => row._id === 'bz1')?.__updatedAt).toBe(T2);
  });

  it('uebernimmt eine geaenderte Zeile als gespeichert, wenn der Server schon denselben Inhalt hat', () => {
    const result = sync(
      [
        { _id: 'bz1', bz: 'gleich', __localState: 'modified', __updatedAt: T1 },
        { _id: 'bz2', bz: 'lokal', __localState: 'modified', __updatedAt: T1 },
      ],
      [
        { _id: 'bz1', bz: 'gleich', __updatedAt: T2 },
        { _id: 'bz2', bz: 'alt', __updatedAt: T1 },
      ],
    );
    const rows = result.rows.BZ as unknown as { _id: string; __localState?: string; __updatedAt?: string }[];
    expect(rows.find(row => row._id === 'bz1')).toMatchObject({ __localState: 'unchanged', __updatedAt: T2 });
    expect(rows.find(row => row._id === 'bz2')?.__localState).toBe('modified');
  });
});
