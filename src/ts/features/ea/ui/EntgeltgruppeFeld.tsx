import { DBSelect } from '@db-ux/react-core-components';

import { STANDARD_UNGUELTIG_MELDUNG } from '@/shared/ui/form/dbFeldHelfer';
import EntgeltgruppeOptionen from '@/shared/ui/form/EntgeltgruppeOptionen';
import { ENTGELTGRUPPE_LABEL } from '../model/entgeltgruppe';

/**
 * Pers-Feld „Entgeltgruppe“ im Panel „Persönliche Daten“ (Einstellungen-Slot `PersFelder` des EA). Die Grund-Entgeltgruppe
 * dient als Vorschlag fuer neue EA-Eintraege (`suggestNextEntgeltgruppe`); `read`/`collect` greifen ueber `#Entgeltgruppe` zu.
 * Auswahl aus `ENTGELTGRUPPEN` (shared), optional (leere Option); ein Altwert ausserhalb der Liste kommt per `read` in die
 * Altwert-Gruppe.
 *
 * @param props - `versteckt`: EA ist in den Einstellungen abgewaehlt -- ausblenden, Wert bleibt im DOM und wird weiter gesammelt.
 */
export default function EntgeltgruppeFeld({ versteckt }: { versteckt: boolean }) {
  return (
    <div className="sp-md-6" hidden={versteckt}>
      <DBSelect
        id="Entgeltgruppe"
        label={ENTGELTGRUPPE_LABEL}
        showLabel
        variant="floating"
        icon="person"
        invalidMessage={STANDARD_UNGUELTIG_MELDUNG}
        defaultValue=""
      >
        <option value="">Keine Angabe</option>
        <EntgeltgruppeOptionen altwertPlatz />
      </DBSelect>
    </div>
  );
}
