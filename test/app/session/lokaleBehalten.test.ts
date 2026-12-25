import { beforeEach, describe, expect, it, vi } from 'bun:test';
import '@/app/features';
import { createCustomTable } from '@/shared/ui/custom-table/CustomTable';

const { mockEwtBulk } = (vi as typeof vi & { hoisted: <T>(factory: () => T) => T }).hoisted(() => ({
  mockEwtBulk: vi.fn(),
}));
vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: vi.fn() }));

import { ewtApi } from '@/features/ewt/model/backend';
Object.assign(ewtApi, { bulk: mockEwtBulk });

import Storage from '@/shared/lib/storage/Storage';
import { flushAll } from '@/shared/lib/autosave/autoSave';
import { applyConflictToTables } from '@/app/session/loadUserDaten.conflict';
import type { TStorageData } from '@/shared/lib/storage/Storage';

type Ewt = { _id?: string; Tag: string; Schicht: string; beginE: string; endeE: string };

const zeile = (_id: string, Tag: string): Ewt => ({ _id, Tag, Schicht: 'T', beginE: '07:00', endeE: '15:45' });

/** Server mit Dokumentenbestand: Delete entfernt, Create legt an (neue Id), Update überschreibt. */
function fakeServer(bestand: Ewt[]) {
  let zaehler = 0;
  mockEwtBulk.mockImplementation(
    async (bulk: { create: (Ewt & { clientRequestId: string })[]; update: Ewt[]; delete: string[] }) => {
      const errors: { operation: string; id?: string; clientRequestId?: string; message: string }[] = [];
      const deleted: string[] = [];
      for (const id of bulk.delete) {
        const i = bestand.findIndex(d => d._id === id);
        if (i >= 0) bestand.splice(i, 1);
        deleted.push(id);
      }
      const updated: Ewt[] = [];
      for (const u of bulk.update) {
        const i = bestand.findIndex(d => d._id === u._id);
        if (i < 0) {
          errors.push({ operation: 'update', id: u._id, message: 'Einsatzwechseltätigkeit nicht gefunden' });
          continue;
        }
        bestand[i] = { ...bestand[i], ...u };
        updated.push(bestand[i]);
      }
      const created: Ewt[] = [];
      const createdReferences: { _id: string; clientRequestId: string }[] = [];
      for (const c of bulk.create) {
        if (bestand.some(d => d.Tag === c.Tag)) {
          errors.push({ operation: 'create', clientRequestId: c.clientRequestId, message: 'Überschneidung' });
          continue;
        }
        const { clientRequestId, ...rest } = c;
        const doc = { ...rest, _id: `neu-${++zaehler}` };
        bestand.push(doc);
        created.push(doc);
        createdReferences.push({ _id: doc._id, clientRequestId });
      }
      return { created, updated, deleted, createdReferences, errors };
    },
  );
}

function tabelle(rows: Ewt[]) {
  document.body.innerHTML = '';
  const el = document.createElement('table');
  el.id = 'tableE';
  document.body.appendChild(el);
  return createCustomTable<Ewt>('tableE', { columns: [{ name: 'Tag', title: 'Tag' }], rows });
}

describe('"Lokale Daten behalten & speichern" bei unbekannter lokaler _id', () => {
  beforeEach(() => {
    Storage.set('Benutzer', 'x');
    Storage.set('Monat', 3);
    Storage.set('Jahr', 2026);
    Storage.set('dataE', []);
    mockEwtBulk.mockReset();
  });

  for (const reihenfolge of ['abgleichen-zuerst', 'markieren-zuerst'] as const) {
    it(`ersetzt die Serverzeile durch die lokale und hinterlässt keine vorgemerkte Löschung (${reihenfolge})`, async () => {
      const a = zeile('a', '2026-03-02'); // nur auf dem Server
      const b = zeile('b', '2026-03-03'); // auf beiden Seiten
      const fake = zeile('f'.repeat(24), '2026-03-02'); // nur lokal, gleicher Inhalt wie `a`
      const table = tabelle([b, fake]);
      const bestand = [a, b].map(r => ({ ...r }));
      fakeServer(bestand);

      applyConflictToTables(
        { EWT: [a, b] } as never,
        new Map<TStorageData, Set<number>>([['dataE', new Set([3])]]),
        reihenfolge,
      );
      await flushAll();

      const zustaende = table.rows.array.map(r => ({ id: r._id, tag: r.cells.Tag, state: r._state }));
      expect(zustaende.filter(z => z.state === 'deleted')).toEqual([]);
      expect(zustaende.filter(z => z.state === 'error')).toEqual([]);
      expect(zustaende).toHaveLength(2);
      expect(zustaende.every(z => z.state === 'unchanged' && z.id)).toBe(true);
      expect(bestand.map(d => d.Tag).sort()).toEqual(['2026-03-02', '2026-03-03']);

      // Zeile `b` ist auf beiden Seiten gleich: sie darf nicht als Änderung gesendet werden (ein Update erhöht
      // `updatedAt` auf dem Server für nichts und macht jede Zeile des Monats zum Konfliktkandidaten).
      const gesendet = mockEwtBulk.mock.calls[0][0] as { update: unknown[]; create: unknown[]; delete: string[] };
      expect(gesendet.update).toEqual([]);
      expect(gesendet.delete).toEqual(['a']);
      expect(gesendet.create).toHaveLength(1);
    });
  }
});
