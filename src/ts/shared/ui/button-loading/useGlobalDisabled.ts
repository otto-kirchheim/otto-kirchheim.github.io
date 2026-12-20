import { useSyncExternalStore } from 'react';

import { isGloballyDisabled, subscribeGlobalDisable } from './globalDisableStore';

/**
 * Globaler `[data-disabler]`-Zustand, reaktiv aus dem `globalDisableStore` gelesen.
 *
 * @param id - Id des Buttons (fuer die Ausnahme von der Sperre).
 * @returns `true`, wenn die `[data-disabler]`-Buttons global deaktiviert sind.
 */
export default function useGlobalDisabled(id?: string): boolean {
  return useSyncExternalStore(subscribeGlobalDisable, () => isGloballyDisabled(id));
}
