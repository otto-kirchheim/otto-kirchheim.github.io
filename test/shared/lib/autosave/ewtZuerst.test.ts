import { beforeEach, describe, expect, it, vi } from 'bun:test';
import '@/app/features';
import { createCustomTable } from '@/shared/ui/custom-table/CustomTable';

vi.mock('@/shared/ui/snackbar/CustomSnackbar', () => ({ createSnackBar: vi.fn() }));

import { ewtApi } from '@/features/ewt/model/backend';
import { eaApi } from '@/features/ea/model/backend';
import { nebengeldApi } from '@/features/ez/model/backend';
import getEaDaten from '@/features/ea/model/getEaDaten';
import getNebengeldDaten from '@/features/ez/model/getNebengeldDaten';
import Storage from '@/shared/lib/storage/Storage';
import {
  flushAll,
  flushResource,
  getResourceStatus,
  scheduleAutoSave,
  sichereTabellenLokal,
} from '@/shared/lib/autosave/autoSave';
import { onEvent } from '@/shared/lib/events/appEvents';

type Zeile = Record<string, unknown> & { clientRequestId: string };

const aufrufe: { ressource: string; create: Zeile[] }[] = [];

/** Antwortet wie das Backend, etwas verzögert, damit eine falsche Reihenfolge auffällt. */
function antworte(ressource: string, ms: number) {
  return vi.fn(async (bulk: { create: Zeile[] }) => {
    aufrufe.push({ ressource, create: bulk.create });
    await new Promise(resolve => setTimeout(resolve, ms));
    return {
      created: bulk.create.map(item => ({ ...item, _id: `id-${ressource}`, User: 'u' })),
      updated: [],
      deleted: [],
      createdReferences: bulk.create.map(item => ({ _id: `id-${ressource}`, clientRequestId: item.clientRequestId })),
      errors: [],
    };
  });
}

function tabelle(id: string) {
  const el = document.createElement('table');
  el.id = id;
  document.body.appendChild(el);
  return createCustomTable<Record<string, unknown>>(id, { columns: [{ name: 'Tag', title: 'Tag' }], rows: [] });
}

/** Offline-Lage: EWT noch ohne `_id`, der EA-Eintrag desselben Tags deshalb ohne Verknüpfung. */
function legeAn(): void {
  document.body.innerHTML = '';
  const ewtZeile = { Tag: '2026-10-19', Schicht: 'T', beginE: '07:00', endeE: '15:45' };
  const eaZeile = { Tag: '19.10.2026', Dauer: '05:00', Taetigkeit: 'x', Entgeltgruppe: '' };
  tabelle('tableEA').rows.add(eaZeile);
  Storage.set('dataEA', [eaZeile]);
  tabelle('tableE').rows.add(ewtZeile);
}

describe('EWT wird vor den verknüpften Zeilen gesendet', () => {
  beforeEach(() => {
    Storage.set('Benutzer', 'x');
    Storage.set('Monat', 10);
    Storage.set('Jahr', 2026);
    Storage.set('dataE', []);
    aufrufe.length = 0;
    Object.assign(ewtApi, { bulk: antworte('ewt', 30) });
    Object.assign(eaApi, { bulk: antworte('ea', 0) });
    Object.assign(nebengeldApi, { bulk: antworte('n', 0) });
  });

  it('beim Speichern aller Ressourcen: EA geht danach und mit der neuen EWT-Id raus', async () => {
    legeAn();

    await flushAll();

    expect(aufrufe.map(a => a.ressource)).toEqual(['ewt', 'ea']);
    expect(aufrufe[1].create[0].EWT).toBe('id-ewt');
  });

  it('beim einzelnen Senden der EA: eine vorgemerkte EWT geht zuerst', async () => {
    legeAn();
    scheduleAutoSave('EWT');

    await flushResource('EA');

    expect(aufrufe.map(a => a.ressource)).toEqual(['ewt', 'ea']);
    expect(aufrufe[1].create[0].EWT).toBe('id-ewt');
  });

  it('geht die Verbindung beim Warten auf die EWT weg: EA bleibt vorgemerkt', async () => {
    legeAn();
    scheduleAutoSave('EWT');
    Object.assign(ewtApi, {
      bulk: vi.fn(async (bulk: { create: Zeile[] }) => {
        const antwort = await antworte('ewt', 0)(bulk);
        Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
        return antwort;
      }),
    });

    try {
      await flushResource('EA');
      expect(aufrufe.map(a => a.ressource)).toEqual(['ewt']);
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    }
  });

  it('ein Fehler im Nachlauf macht das Speichern der EWT nicht zum Fehlschlag', async () => {
    legeAn();
    const abmelden = onEvent('ewt:persisted', () => {
      throw new Error('Listener kaputt');
    });

    try {
      await flushResource('EWT');
      expect(getResourceStatus('EWT').status).toBe('saved');
    } finally {
      abmelden();
    }
  });

  /** Offline angelegt, in den Storage geschrieben, neu geladen: die Zeile kommt über den echten Ladeweg zurück. */
  it.each([
    ['EA', 'tableEA', 'dataEA', { Tag: '19.10.2026', Dauer: '05:00', Taetigkeit: 'x', Entgeltgruppe: '' }],
    ['N', 'tableN', 'dataN', { Tag: '19.10.2026', Beginn: '01:00', Ende: '02:00', Auftragsnummer: '' }],
  ] as const)(
    'nach dem Neuladen wird %s weiter mit der neuen EWT verknüpft',
    async (ressource, tabelleId, key, zeile) => {
      document.body.innerHTML = '';
      tabelle(tabelleId).rows.add({ ...zeile });
      Storage.set(key, []);
      sichereTabellenLokal();

      document.body.innerHTML = '';
      const geladen =
        ressource === 'EA'
          ? getEaDaten(undefined, undefined, { scope: 'all' })
          : getNebengeldDaten(undefined, undefined, { scope: 'all' });
      expect(geladen).toHaveLength(1);
      tabelle(tabelleId).rows.load(geladen as unknown as Record<string, unknown>[]);
      tabelle('tableE').rows.add({ Tag: '2026-10-19', Schicht: 'T', beginE: '07:00', endeE: '15:45' });

      await flushAll();

      const gesendet = aufrufe.find(a => a.ressource === (ressource === 'EA' ? 'ea' : 'n'));
      expect(gesendet?.create[0]).toMatchObject({ EWT: 'id-ewt' });
    },
  );
});
