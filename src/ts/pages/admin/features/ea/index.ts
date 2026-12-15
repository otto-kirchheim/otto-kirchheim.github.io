import { ENTGELTGRUPPEN_ALLE } from '@otto-kirchheim/nebengeld-shared';
import type { AdminFeature } from '../../adminFeatures';
import katalog from './katalog';

/** Admin-Anteile des Entgeltausgleichs (`ea`). */
const adminFeature: AdminFeature = {
  id: 'ea',
  resources: [
    {
      label: 'Entgeltausgleich',
      shortLabel: 'EA',
      endpoint: 'entgeltausgleich',
      tableFields: ['User', 'Jahr', 'Monat', 'Tag', 'Dauer'],
      extraFields: ['EWT', 'Taetigkeit', 'Entgeltgruppe', 'createdAt', 'updatedAt'],
      schemaFields: ['User', 'EWT', 'Jahr', 'Monat', 'Tag', 'Dauer', 'Taetigkeit', 'Entgeltgruppe'],
      nurDatumFelder: ['Tag'],
      zeitFelder: ['Dauer'],
    },
  ],
  // Verknuepfung auf die EWT (Feld `EWT`); ohne das EWT-Feature entfaellt der Link.
  crossRefs: { EWT: { endpoint: 'einsatzwechseltaetigkeiten' } },
  formular: { code: 'ea', label: 'Endgeltausgleich (EA)', order: 4, katalog },
  statsRows: [
    { label: 'Entgeltausgleich-Einträge', countKey: 'entgeltausgleich', growthKey: 'entgeltausgleichLast7d' },
  ],
  // Pers-Felder, die nur der Entgeltausgleich nutzt (Vorbelegung neuer EA-Eintraege).
  profilVorlage: {
    persFelder: [
      { key: 'Taetigkeit', label: 'Tätigkeit (Entgeltausgleich)' },
      {
        key: 'Entgeltgruppe',
        label: 'Entgeltgruppe (Entgeltausgleich)',
        type: 'select',
        options: [
          { value: '', label: 'Bitte wählen…' },
          ...ENTGELTGRUPPEN_ALLE.map(value => ({ value, label: value })),
        ],
      },
    ],
  },
};

export default adminFeature;
