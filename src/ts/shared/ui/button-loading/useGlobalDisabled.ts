import { useSyncExternalStore } from 'react';

import { isGloballyDisabled, subscribeGlobalDisable } from './globalDisableStore';

/**
 * Globaler `[data-disabler]`-Zustand, reaktiv aus dem `globalDisableStore` gelesen.
 *
 * @param id - Id des Buttons (fuer die Ausnahme von der Sperre).
 * @param offlineOk - `true`, wenn der Button auch ohne Verbindung arbeitet.
 * @returns `true`, wenn der Button gesperrt ist.
 */
export default function useGlobalDisabled(id?: string, offlineOk = false): boolean {
  return useSyncExternalStore(subscribeGlobalDisable, () => isGloballyDisabled(id, offlineOk));
}
