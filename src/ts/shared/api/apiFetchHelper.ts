import { unwrapEnvelope } from '@/shared/types/api';
import type { ApiHttpResponse } from '@/shared/types/api';
import { FetchRetry } from './FetchRetry';

/** API-Pfadsegment einer Ressource (z. B. `nebengeld`); die Features legen es in `model/backend.ts` fest. */
export type ResourceName = string;

/** Bulk-Operation Request */
export interface BulkRequest<TCreate = unknown, TUpdate = unknown> {
  create?: TCreate[];
  update?: (TUpdate & { _id: string })[];
  delete?: string[];
}

/** Fehlerklassen aus `backend/src/shared/base/bulkErrorCode.ts`. */
export type BulkErrorCode = 'NOT_FOUND' | 'VALIDATION' | 'OVERLAP' | 'DUPLICATE' | 'BUSINESS_RULE' | 'UNKNOWN';

export interface BulkErrorEntry {
  operation: 'create' | 'update' | 'delete';
  index?: number;
  id?: string;
  clientRequestId?: string;
  message: string;
  /** Maschinenlesbare Fehlerklasse des Backends; fehlt bei aelteren Backends. */
  code?: BulkErrorCode;
  /** Frontend-only: menschenlesbare Zeilenbeschreibung für den Fehlerdialog. */
  label?: string;
}

/** Bulk-Operation Response */
export interface BulkResponse<T = unknown> {
  created: T[];
  updated: T[];
  deleted: string[];
  createdReferences?: { _id: string; clientRequestId: string }[];
  errors: BulkErrorEntry[];
}

/**
 * Ruft die API über `FetchRetry` auf und liefert die entpackte `data` der Antwort.
 *
 * @typeParam I - Typ des Request-Bodys.
 * @typeParam T - Typ der Antwortdaten.
 * @param path - Pfad relativ zur API-URL, ohne führenden Slash.
 * @param data - Optionaler JSON-Body.
 * @param method - HTTP-Methode; Standard `GET`.
 * @returns `data` des Antwort-Envelopes.
 * @throws {Error} Bei Netz-/Fetch-Fehlern oder einer Fehlerantwort (Status ab 400).
 */
export async function apiFetch<I, T>(
  path: string,
  data?: I,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'GET',
): Promise<T> {
  const result = await FetchRetry<I, T>(path, data, method);
  if (result instanceof Error) throw result;
  return unwrapEnvelope(result as unknown as ApiHttpResponse<T>);
}

/**
 * Lädt alle Dokumente einer Ressource für ein Jahr, mappt sie ins Frontend-Format und ermittelt den jüngsten `updatedAt`-Zeitstempel (für den Sync-Vergleich).
 *
 * @typeParam TBackend - Backend-Dokumenttyp.
 * @typeParam TFrontend - Frontend-Zeilentyp.
 * @param resource - Ressourcenname als API-Pfadsegment.
 * @param year - Jahr.
 * @param mapper - Wandelt ein Backend-Dokument in eine Frontend-Zeile.
 * @returns Gemappte Zeilen und der größte `updatedAt`-Wert (`null` ohne Zeitstempel).
 */
export async function loadResourceYear<TBackend extends { updatedAt?: string }, TFrontend>(
  resource: ResourceName,
  year: number,
  mapper: (doc: TBackend) => TFrontend,
): Promise<{ data: TFrontend[]; maxUpdatedAt: string | null }> {
  const docs = await apiFetch<undefined, TBackend[]>(`${resource}/${year}`);
  // `__updatedAt` = Basisstand der Zeile (Meta-Feld wie `__localState`, wird an API-Grenzen entfernt).
  const data = docs.map(doc => (doc.updatedAt ? { ...mapper(doc), __updatedAt: doc.updatedAt } : mapper(doc)));
  const timestamps = docs.map(d => d.updatedAt).filter((t): t is string => !!t);
  const maxUpdatedAt = timestamps.length > 0 ? timestamps.reduce((a, b) => (a > b ? a : b)) : null;
  return { data, maxUpdatedAt };
}

/**
 * Sendet Anlegen, Ändern und Löschen einer Ressource gebündelt an `<resource>/bulk`.
 *
 * @typeParam TBackend - Backend-Dokumenttyp.
 * @param resource - Ressourcenname als API-Pfadsegment.
 * @param bulk - Zu sendende Änderungen.
 * @returns Ergebnis je Operation samt Fehlern.
 */
export async function bulkResource<TBackend>(
  resource: ResourceName,
  bulk: BulkRequest,
): Promise<BulkResponse<TBackend>> {
  return apiFetch<BulkRequest, BulkResponse<TBackend>>(`${resource}/bulk`, bulk, 'POST');
}
