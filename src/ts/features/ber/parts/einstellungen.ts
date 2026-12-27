import type { FeatureParts } from '@/shared/lib/feature';
import BereitschaftAbschnitt from '../ui/BereitschaftEinstellungenAbschnitt';
import { CustomTable } from '@/shared/ui/custom-table/CustomTable';
import type { CustomHTMLTableElement, IVorgabenUvorgabenB } from '@/types';
import { default as tableToArray } from '@/shared/lib/ressource/tableToArray';
import generateEingabeTabelleEinstellungenVorgabenB from '@/features/ber/model/generateEingabeTabelleEinstellungenVorgabenB';
import saveTableDataVorgabenU from '@/features/ber/model/saveTableDataVorgabenU';
import { BereitschaftsEinsatzZeiträume } from '../model/constants';
import Storage from '@/shared/lib/storage/Storage';

/**
 * Einstellungen-Slot der Bereitschaft: Abschnitt mit den Einsatzzeiträumen (`VorgabenB`, Tabelle `#tableVE`).
 * Ohne gespeicherte `VorgabenB` gelten die Standard-Einsatzzeiträume.
 */
const einstellungen: FeatureParts['einstellungen'] = {
  sections: [
    {
      id: 'collapseThree',
      titel: 'Bereitschaft',
      order: 40,
      Component: BereitschaftAbschnitt,
      onboarding: {
        titel: 'Bereitschaft prüfen',
        beschreibung:
          'Prüfe, ob die Vorlagen (Wochentage, Zeiträume und Schichten) deiner Bereitschaftsplanung entsprechen.',
      },
    },
  ],

  /**
   * Laedt die Einsatzzeiträume in die Tabelle und uebernimmt sie in `VorgabenU`.
   *
   * @param vorgabenU - Benutzer-Vorgaben.
   * @throws {Error} Wenn `#tableVE` fehlt.
   */
  read(vorgabenU) {
    const VorgabenB = vorgabenU.VorgabenB ?? BereitschaftsEinsatzZeiträume;

    const table = document.querySelector<CustomHTMLTableElement<IVorgabenUvorgabenB>>('#tableVE');
    if (!table) throw new Error('Tabelle nicht gefunden');
    const ftVE = table.instance;

    if (ftVE instanceof CustomTable) {
      // rows.load() ist synchron (siehe Rows.ts) -- saveTableDataVorgabenU() liest danach
      // garantiert den frisch geladenen State, kein Race moeglich.
      // Das Befuellen ist keine Aenderung des Benutzers: der Zeitstempel bleibt, sonst erkennt der Abgleich nach einer
      // Offline-Phase Aenderungen anderer Geraete nicht (`syncVorgabenU`).
      const stand = Storage.getTimestamp('VorgabenU');
      ftVE.rows.load([...Object.values(VorgabenB)]);
      const gespeichert = saveTableDataVorgabenU(ftVE);
      if (stand) Storage.setWithTimestamp('VorgabenU', gespeichert, stand);
    } else generateEingabeTabelleEinstellungenVorgabenB(VorgabenB);
  },

  collect: () => ({
    VorgabenB: Object.fromEntries(tableToArray('tableVE').entries()) as { [key: string]: IVorgabenUvorgabenB },
  }),
};

export default einstellungen;
