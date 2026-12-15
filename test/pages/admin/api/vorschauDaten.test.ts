import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test';

const { fetchRetryMock } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  fetchRetryMock: vi.fn(),
}));

vi.mock('@/shared/api/FetchRetry', () => ({
  FetchRetry: fetchRetryMock,
  getServerUrl: vi.fn(),
}));

import { featureLifecycleRegistry, featureRegistry } from '@/shared/lib/feature';
import type { FeatureDefinition } from '@/shared/lib/feature';
import { ladeBenutzerPdfDaten, ladeVorschauBenutzer } from '@/pages/admin/api/vorschauDaten';

const antworten = (pfad: string): unknown => {
  if (pfad.startsWith('user-profiles/user/u1'))
    return { success: true, data: { Pers: { Vorname: 'Max', Nachname: 'Muster', OE: ['V', 'IW'] } } };
  if (pfad.startsWith('vorgaben/2026'))
    return { success: true, data: { _id: 2026, Vorgaben: [{ key: 1, value: { PrivatPKWTarif: 0.3 } }] } };
  if (pfad.startsWith('admin/entgeltausgleich')) {
    const seite = Number(new URL(`http://x/${pfad}`).searchParams.get('page'));
    const zeilen =
      seite === 1 ? [{ _id: '1', Tag: '2026-03-15' }, { _id: 'kaputt' }] : [{ _id: '2', Tag: '2026-03-20' }];
    return { success: true, data: { data: zeilen, total: 201, limit: 200, skip: 0 } };
  }
  if (pfad === 'users')
    return {
      success: true,
      data: [
        { _id: 'b', userName: 'zoe', x: 1 },
        { _id: 'a', userName: 'Anna' },
      ],
    };
  return { success: false, message: `unerwartet: ${pfad}`, statusCode: 404 };
};

const definition: FeatureDefinition = {
  meta: {
    id: 'ea',
    label: 'EA',
    icon: 'x',
    order: 1,
    legacyDefaultOn: false,
    legacy: { lifecycleName: 'EA', tabKey: 'ea', paneId: 'EA', rootId: 'r', navId: 'n', saveButtonId: 's' },
    pdf: { modus: 'EA', formular: 'ea', dateiPraefix: 'EA' },
    resources: [
      {
        key: 'EA',
        storageKey: 'dataEA',
        tableId: 'tableEA',
        beschreibung: 'EA',
        monatOf: () => 3,
        periodOf: () => undefined,
        api: {
          // Dokument ohne Tag ist "unvollständig" und wird übersprungen.
          fromBackend: (doc: unknown) => {
            const d = doc as { _id: string; Tag?: string };
            if (!d.Tag) throw new Error('unvollständig');
            return { _id: d._id, Tag: d.Tag };
          },
        } as never,
      },
    ],
  },
  parts: {
    data: async () => ({ default: { tableRows: { EA: (rows: unknown[]) => rows } } }) as never,
    pdf: async () =>
      ({
        default: {
          baueDaten: (kontext: { tabellen?: { EA?: unknown[] }; vorgabenU: { Pers: { Vorname: string } } }) => ({
            Daten: { EA: kontext.tabellen?.EA ?? [] },
            Vorname: kontext.vorgabenU.Pers.Vorname,
          }),
        },
      }) as never,
  },
};

describe('ladeBenutzerPdfDaten', () => {
  beforeEach(() => {
    featureRegistry.clear();
    featureLifecycleRegistry.clearAll();
    featureRegistry.define(definition);
    fetchRetryMock.mockReset();
    fetchRetryMock.mockImplementation(async (pfad: string) => antworten(pfad));
  });
  afterEach(() => {
    featureRegistry.clear();
    featureLifecycleRegistry.clearAll();
  });

  it('lädt Profil, Vorgaben und alle Seiten der Ressource und baut die Daten wie der Download', async () => {
    const ergebnis = await ladeBenutzerPdfDaten('u1', 'ea', 3, 2026);

    const pfade = fetchRetryMock.mock.calls.map(c => c[0] as string);
    expect(pfade.filter(p => p.startsWith('admin/entgeltausgleich'))).toHaveLength(2);
    expect(pfade.find(p => p.startsWith('admin/entgeltausgleich'))).toContain('userId=u1');
    expect(pfade.find(p => p.startsWith('admin/entgeltausgleich'))).toContain('Jahr=2026');

    const daten = ergebnis.daten as Record<string, unknown>;
    expect(daten.Daten).toEqual({
      EA: [
        { _id: '1', Tag: '2026-03-15' },
        { _id: '2', Tag: '2026-03-20' },
      ],
    });
    expect(ergebnis.zeilen).toBe(2);
    expect(daten.Vorname).toBe('Max');
    expect(daten.Monat).toBe(3);
    expect(daten.Jahr).toBe(2026);
    expect(daten.VorgabenGeld).toEqual({ PrivatPKWTarif: 0.3 });
  });

  it('sortiert wie der normale Weg nach Tag aufsteigend, auch wenn die Admin-API absteigend (createdAt) liefert', async () => {
    fetchRetryMock.mockImplementation(async (pfad: string) => {
      if (!pfad.startsWith('admin/entgeltausgleich')) return antworten(pfad);
      const seite = Number(new URL(`http://x/${pfad}`).searchParams.get('page'));
      const zeilen =
        seite === 1
          ? [
              { _id: 'c', Tag: '2026-03-20' },
              { _id: 'b', Tag: '2026-03-15' },
            ]
          : [{ _id: 'a', Tag: '2026-03-15' }];
      return { success: true, data: { data: zeilen, total: 201, limit: 200, skip: 0 } };
    });

    const ergebnis = await ladeBenutzerPdfDaten('u1', 'ea', 3, 2026);

    const ids = ((ergebnis.daten as Record<string, unknown>).Daten as { EA: { _id: string }[] }).EA.map(z => z._id);
    expect(ids).toEqual(['a', 'b', 'c']);
  });

  it('wirft bei unbekanntem Formular', async () => {
    await expect(ladeBenutzerPdfDaten('u1', 'gibtsnicht', 3, 2026)).rejects.toThrow('Kein Feature');
  });

  it('reicht Fehler der API durch (Aufrufer fällt auf Beispieldaten zurück)', async () => {
    fetchRetryMock.mockImplementation(async () => ({ success: false, message: 'Verboten', statusCode: 403 }));
    await expect(ladeBenutzerPdfDaten('u1', 'ea', 3, 2026)).rejects.toThrow();
  });
});

describe('ladeVorschauBenutzer', () => {
  it('liefert nur Id und Namen, nach Namen sortiert', async () => {
    fetchRetryMock.mockImplementation(async (pfad: string) => antworten(pfad));
    expect(await ladeVorschauBenutzer()).toEqual([
      { _id: 'a', userName: 'Anna' },
      { _id: 'b', userName: 'zoe' },
    ]);
  });
});
