import { describe, expect, it } from 'bun:test';
import {
  stableSerialize,
  rowSignature,
  mapCreatedIdsByClientRequestId,
  mapCreatedIdsByContent,
  buildCreatePayloadWithClientRequestId,
  mapServerDocToFrontend,
} from '@/shared/lib/autosave/changeTracking';
import '@/app/features';
import type { CustomTable, CustomTableTypes, Row } from '@/shared/ui/custom-table/CustomTable';

describe('changeTracking', () => {
  describe('stableSerialize', () => {
    it('serializes null', () => {
      expect(stableSerialize(null)).toBe('null');
    });

    it('serializes undefined', () => {
      expect(stableSerialize(undefined)).toBe(undefined as unknown as string);
    });

    it('serializes primitives', () => {
      expect(stableSerialize(42)).toBe('42');
      expect(stableSerialize('hello')).toBe('"hello"');
      expect(stableSerialize(true)).toBe('true');
    });

    it('serializes arrays', () => {
      expect(stableSerialize([1, 2, 3])).toBe('[1,2,3]');
    });

    it('serializes objects with sorted keys', () => {
      expect(stableSerialize({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');
    });

    it('serializes nested objects with sorted keys', () => {
      const obj = { z: { b: 2, a: 1 }, a: [3, 1] };
      expect(stableSerialize(obj)).toBe('{"a":[3,1],"z":{"a":1,"b":2}}');
    });

    it('is deterministic regardless of key insertion order', () => {
      const a = { x: 1, y: 2, z: 3 };
      const b = { z: 3, x: 1, y: 2 };
      expect(stableSerialize(a)).toBe(stableSerialize(b));
    });

    it('handles empty objects and arrays', () => {
      expect(stableSerialize({})).toBe('{}');
      expect(stableSerialize([])).toBe('[]');
    });
  });

  describe('rowSignature', () => {
    it('omits _id, updatedAt, createdAt, __v', () => {
      const row = { _id: '123', updatedAt: 'x', createdAt: 'y', __v: 0, Beginn: 'a', Ende: 'b', Pause: 0 };
      const sig = rowSignature('BZ', row as unknown as CustomTableTypes);
      expect(sig).not.toContain('_id');
      expect(sig).not.toContain('updatedAt');
      expect(sig).not.toContain('createdAt');
      expect(sig).not.toContain('__v');
      expect(sig).toContain('Beginn');
    });

    it('includes Bereitschaftszeitraum for BE resource', () => {
      const row = { Beginn: '10:00', Ende: '12:00', Bereitschaftszeitraum: ['456'] };
      const sig = rowSignature('BE', row as unknown as CustomTableTypes);
      expect(sig).toContain('Bereitschaftszeitraum');
    });

    it('omits EWT for N resource', () => {
      const row = { Tag: '01.03.2026', EWT: 'ewt-123' };
      const sig = rowSignature('N', row as unknown as CustomTableTypes);
      expect(sig).not.toContain('EWT');
    });

    it('omits undefined values', () => {
      const row = { Beginn: 'a', Ende: undefined, Pause: 0 };
      const sig = rowSignature('BZ', row as unknown as CustomTableTypes);
      expect(sig).not.toContain('Ende');
    });

    it('produces same signature for same content regardless of key order', () => {
      const row1 = { Beginn: 'a', Pause: 0 };
      const row2 = { Pause: 0, Beginn: 'a' };
      expect(rowSignature('BZ', row1 as unknown as CustomTableTypes)).toBe(
        rowSignature('BZ', row2 as unknown as CustomTableTypes),
      );
    });
  });

  describe('mapCreatedIdsByClientRequestId', () => {
    function mockRows(rows: { _state: string; _clientRequestId?: string }[]): Row<CustomTableTypes>[] {
      return rows as unknown as Row<CustomTableTypes>[];
    }

    it('returns empty map for empty references', () => {
      const rows = mockRows([{ _state: 'new', _clientRequestId: 'crid-1' }]);
      const result = mapCreatedIdsByClientRequestId(rows, []);
      expect(result.size).toBe(0);
    });

    it('maps pending rows by clientRequestId', () => {
      const rows = mockRows([
        { _state: 'new', _clientRequestId: 'crid-1' },
        { _state: 'new', _clientRequestId: 'crid-2' },
      ]);
      const refs = [
        { _id: 'server-id-1', clientRequestId: 'crid-1' },
        { _id: 'server-id-2', clientRequestId: 'crid-2' },
      ];
      const result = mapCreatedIdsByClientRequestId(rows, refs);
      expect(result.size).toBe(2);
      expect(result.get(0)).toBe('server-id-1');
      expect(result.get(1)).toBe('server-id-2');
    });

    it('skips rows without clientRequestId', () => {
      const rows = mockRows([{ _state: 'new' }]);
      const refs = [{ _id: 'server-id-1', clientRequestId: 'crid-unknown' }];
      const result = mapCreatedIdsByClientRequestId(rows, refs);
      expect(result.size).toBe(0);
    });
  });

  describe('mapCreatedIdsByContent', () => {
    function mockRows(rows: { _state: string; cells: Record<string, unknown> }[]): Row<CustomTableTypes>[] {
      return rows as unknown as Row<CustomTableTypes>[];
    }

    it('returns empty map for empty docs', () => {
      const rows = mockRows([{ _state: 'new', cells: { Beginn: 'a', Ende: 'b', Pause: 0 } }]);
      const result = mapCreatedIdsByContent('BZ', rows, []);
      expect(result.size).toBe(0);
    });

    it('matches created docs to pending rows by content signature', () => {
      const rows = mockRows([{ _state: 'new', cells: { Beginn: 'a', Ende: 'b', Pause: 0 } }]);
      // Server returns same content with _id added
      const createdDocs = [{ _id: 'new-id', Beginn: 'a', Ende: 'b', Pause: 0 }];
      const result = mapCreatedIdsByContent('BZ', rows, createdDocs);
      expect(result.size).toBe(1);
      expect(result.get(0)).toBe('new-id');
    });

    it('matches by signature rather than position when the response order differs', () => {
      const rows = mockRows([
        { _state: 'new', cells: { Beginn: 'row0-begin', Ende: 'row0-end', Pause: 0 } },
        { _state: 'new', cells: { Beginn: 'row1-begin', Ende: 'row1-end', Pause: 0 } },
      ]);
      // Server responds in reversed order relative to the pending rows.
      // Backend docs use the capitalized field names that bzFromBackend maps from.
      const createdDocs = [
        { _id: 'id-for-row1', Beginn: 'row1-begin', Ende: 'row1-end', Pause: 0 },
        { _id: 'id-for-row0', Beginn: 'row0-begin', Ende: 'row0-end', Pause: 0 },
      ];
      const result = mapCreatedIdsByContent('BZ', rows, createdDocs);
      expect(result.get(0)).toBe('id-for-row0');
      expect(result.get(1)).toBe('id-for-row1');
    });

    it('vergibt uebrige Ids erst nach allen Inhaltstreffern (kein Id-Klau an spaetere Zeilen)', () => {
      // Zeile 0 passt inhaltlich zu keinem Dokument (Server normalisiert), Zeile 1 passt zu `id-row1`.
      // Der Positionsrest darf `id-row1` nicht schon an Zeile 0 vergeben: sonst bekommen zwei Zeilen
      // dieselbe Server-Zeile und `applyServerRowsToTable` ueberschreibt die Eingabe der einen.
      const rows = mockRows([
        { _state: 'new', cells: { Beginn: 'x', Ende: 'y', Pause: 99 } },
        { _state: 'new', cells: { Beginn: 'row1-begin', Ende: 'row1-end', Pause: 0 } },
      ]);
      const createdDocs = [
        { _id: 'id-row1', Beginn: 'row1-begin', Ende: 'row1-end', Pause: 0 },
        { _id: 'id-row0', Beginn: 'normalisiert', Ende: 'anders', Pause: 0 },
      ];
      const result = mapCreatedIdsByContent('BZ', rows, createdDocs);
      expect(result.get(1)).toBe('id-row1');
      expect(result.get(0)).toBe('id-row0');
    });

    it('falls back to positional matching for unmatched signatures', () => {
      const rows = mockRows([{ _state: 'new', cells: { Beginn: 'x', Ende: 'y', Pause: 99 } }]);
      // Doc has different content — no signature match
      const createdDocs = [{ _id: 'fallback-id', Beginn: 'a', Ende: 'b', Pause: 0 }];
      const result = mapCreatedIdsByContent('BZ', rows, createdDocs);
      expect(result.size).toBe(1);
      expect(result.get(0)).toBe('fallback-id');
    });
  });

  describe('buildCreatePayloadWithClientRequestId', () => {
    function mockTable(
      rows: { _state: string; _clientRequestId?: string; cells: Record<string, unknown> }[],
    ): CustomTable<CustomTableTypes> {
      return { rows: { array: rows } } as unknown as CustomTable<CustomTableTypes>;
    }

    it('assigns clientRequestId to pending new rows and create items', () => {
      const row: Record<string, unknown> = { _state: 'new', cells: { Beginn: 'a', Ende: 'b', Pause: 0 } };
      const table = mockTable([row as any]);
      const createItems = [{ Beginn: 'a', Ende: 'b', Pause: 0 } as unknown as CustomTableTypes];

      const result = buildCreatePayloadWithClientRequestId('BZ', table, createItems);
      expect(result).toHaveLength(1);
      expect(result[0].clientRequestId).toBeDefined();
      expect(typeof result[0].clientRequestId).toBe('string');
      expect(row._clientRequestId).toBeDefined();
    });

    it('reuses existing clientRequestId from row', () => {
      const row = { _state: 'new', _clientRequestId: 'existing-crid', cells: { Beginn: 'a', Ende: 'b', Pause: 0 } };
      const table = mockTable([row]);
      const createItems = [{ Beginn: 'a', Ende: 'b', Pause: 0 } as unknown as CustomTableTypes];

      const result = buildCreatePayloadWithClientRequestId('BZ', table, createItems);
      expect(result[0].clientRequestId).toBe('existing-crid');
    });

    it('behaelt die clientRequestId einer fehlgeschlagenen neuen Zeile beim erneuten Senden (Idempotenz)', () => {
      // Fehlerzeile mit Ursprung `new` landet wieder in `changes.create`; ohne ihre eigene Id wuerde der Server
      // beim Retry ein zweites Dokument anlegen und die Antwort liesse sich der Zeile nicht zuordnen.
      const row = {
        _state: 'error',
        _errorState: 'new',
        _clientRequestId: 'fehler-crid',
        cells: { Beginn: 'a', Ende: 'b', Pause: 0 },
      };
      const table = mockTable([row as any]);
      const createItems = [{ Beginn: 'a', Ende: 'b', Pause: 0 } as unknown as CustomTableTypes];

      const result = buildCreatePayloadWithClientRequestId('BZ', table, createItems);
      expect(result[0].clientRequestId).toBe('fehler-crid');
    });

    it('generates new clientRequestId when no signature match in pending rows', () => {
      const table = mockTable([{ _state: 'new', cells: { Beginn: 'x', Ende: 'y', Pause: 99 } }]);
      const createItems = [{ Beginn: 'a', Ende: 'b', Pause: 0 } as unknown as CustomTableTypes];

      const result = buildCreatePayloadWithClientRequestId('BZ', table, createItems);
      expect(result[0].clientRequestId).toBeDefined();
    });
  });

  describe('mapServerDocToFrontend', () => {
    it('maps BZ backend doc to frontend format', () => {
      const doc = {
        _id: 'bz1',
        Beginn: '2026-03-10T10:00:00.000Z',
        Ende: '2026-03-10T18:00:00.000Z',
        Pause: 30,
        Monat: 3,
        Jahr: 2026,
      };
      const result = mapServerDocToFrontend('BZ', doc) as Record<string, unknown>;
      expect(result._id).toBe('bz1');
      expect(result.Beginn).toBe('2026-03-10T10:00:00.000Z');
      expect(result.Pause).toBe(30);
    });

    it('maps BE backend doc to frontend format', () => {
      const doc = {
        _id: 'be1',
        Tag: '2026-03-10',
        Beginn: '14:00',
        Ende: '16:00',
        Monat: 3,
        Jahr: 2026,
        LRE: 'LRE 1',
        PrivatKm: 0,
      };
      const result = mapServerDocToFrontend('BE', doc) as Record<string, unknown>;
      expect(result._id).toBe('be1');
      expect(result.Tag).toBe('10.03.2026');
    });

    it('maps EWT backend doc to frontend format', () => {
      const doc = { _id: 'ewt1', Tag: '2026-03-01', Monat: 3, Jahr: 2026 };
      const result = mapServerDocToFrontend('EWT', doc) as Record<string, unknown>;
      expect(result._id).toBe('ewt1');
      expect(result.Tag).toBe('2026-03-01');
    });

    it('maps N backend doc to frontend format', () => {
      const doc = { _id: 'n1', Tag: '2026-03-01', Monat: 3, Jahr: 2026, Zulagen: [{ Typ: '040', Wert: 2 }] };
      const result = mapServerDocToFrontend('N', doc) as Record<string, unknown>;
      expect(result._id).toBe('n1');
      expect(result.Tag).toBe('01.03.2026');
    });
  });
});
