import type { JSX } from 'react';

import { DBStack } from '@db-ux/react-core-components';
import { DbFeld } from '@/shared/ui/form/DbFeld';
import type { SchichtBase } from '@/types';

/**
 * Beschriftete Eingaben für Beginn, Ende und Pause in einer Zeile ohne Umbruch: auf schmalen Geräten schrumpfen die
 * Felder. Genutzt von der Zeitzeile und vom Formular "Neue Zeitvariante".
 *
 * @param props - `value` (aktuelle Zeiten) und `onChange` mit dem geänderten Teil.
 */
export function ZeitFelder({
  value,
  onChange,
}: {
  value: SchichtBase;
  onChange: (teil: Partial<SchichtBase>) => void;
}): JSX.Element {
  return (
    <DBStack direction="row" alignment="end" justifyContent="center" gap="2x-small">
      <DbFeld
        type="time"
        beschriftung="Beginn"
        beschriftungZeigen
        dicht
        huelleStyle={{ flex: '0 1 7rem', minWidth: 0 }}
        value={value.beginn}
        onChange={e => onChange({ beginn: e.target.value })}
      />
      <DbFeld
        type="time"
        beschriftung="Ende"
        beschriftungZeigen
        dicht
        huelleStyle={{ flex: '0 1 7rem', minWidth: 0 }}
        value={value.ende}
        onChange={e => onChange({ ende: e.target.value })}
      />
      <DbFeld
        type="number"
        beschriftung="Pause (min)"
        beschriftungZeigen
        dicht
        feldKlasse="feld-zentriert"
        huelleStyle={{ flex: '0 1 6rem', minWidth: 0 }}
        value={value.pause}
        min={0}
        step={5}
        onChange={e => onChange({ pause: Number(e.target.value) })}
      />
    </DBStack>
  );
}
