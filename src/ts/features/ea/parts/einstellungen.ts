import type { FeatureParts } from '@/shared/lib/feature';
import { setzeEntgeltgruppeWert } from '@/shared/ui/form/entgeltgruppeAuswahl';
import EntgeltgruppeFeld from '../ui/EntgeltgruppeFeld';

/** Liefert das Feld `#Entgeltgruppe`, sofern gerendert. */
const feld = (): HTMLSelectElement | null => document.querySelector<HTMLSelectElement>('#Entgeltgruppe');

/** Einstellungen-Slot des Entgeltausgleichs: kein eigener Abschnitt, nur das Pers-Feld „Entgeltgruppe“. */
const einstellungen: FeatureParts['einstellungen'] = {
  sections: [],
  PersFelder: EntgeltgruppeFeld,

  /**
   * Traegt die gespeicherte Entgeltgruppe ein (leer, wenn keine gepflegt ist). Ein Altwert ausserhalb der
   * Liste bleibt als eigene Option erhalten und geht beim Speichern nicht verloren.
   *
   * @param vorgabenU - Benutzer-Vorgaben; `Pers.Entgeltgruppe` liefert den Wert.
   */
  read(vorgabenU) {
    const select = feld();
    if (select) setzeEntgeltgruppeWert(select, vorgabenU.Pers.Entgeltgruppe ?? '');
  },

  /**
   * Liest die gewaehlte Entgeltgruppe aus (leer = keine Angabe). Keine Textpruefung: Auswahlfeld.
   *
   * @param vorgabenU - Benutzer-Vorgaben mit den bereits eingesammelten persoenlichen Daten.
   * @returns `Pers` mit der Entgeltgruppe; leer, wenn das Feld fehlt.
   */
  collect(vorgabenU) {
    const select = feld();
    if (!select) return {};
    return { Pers: { ...vorgabenU.Pers, Entgeltgruppe: select.value } };
  },
};

export default einstellungen;
