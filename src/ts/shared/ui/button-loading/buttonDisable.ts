import {
  isGloballyDisabled,
  meldeSperraenderung,
  setGloballyDisabled,
  setVersionVeraltetSperre,
} from './globalDisableStore';

/**
 * Traegt den Sperrzustand in die nativen `[data-disabler]`-Buttons ein. `DBLoadingButton`s bleiben aussen vor: React
 * steuert ihr `disabled` selbst (Ladezustand, eigenes `disabled`) und liest den Zustand aus dem `globalDisableStore`.
 */
function uebertrageAufDom(): void {
  document.querySelectorAll<HTMLButtonElement>('button[data-disabler]:not([data-react-loading])').forEach(btn => {
    btn.disabled = isGloballyDisabled(btn.id, btn.hasAttribute('data-offline-ok'));
  });
}

/**
 * Schaltet die Sperre der Buttons mit `[data-disabler]`, z.B. waehrend eines Speicherlaufs. Offline und veraltete
 * Version sperren unabhaengig davon weiter (siehe `globalDisableStore.ts`).
 *
 * @param disabled - `true` sperrt alle Buttons, `false` hebt diese Sperre wieder auf.
 * @param ausser - Id eines Buttons, der trotz Sperre frei bleibt.
 */
export function setDisableButton(disabled: boolean, ausser?: string): void {
  setGloballyDisabled(disabled, ausser);
  uebertrageAufDom();
}

/** Wertet die Sperre neu aus, nach einem Wechsel zwischen online und offline. */
export function aktualisiereButtonSperre(): void {
  uebertrageAufDom();
  meldeSperraenderung();
}

/** Sperrt alle Buttons bis zum Neuladen, weil die App-Version veraltet ist. */
export function sperreFuerVeralteteVersion(): void {
  setVersionVeraltetSperre();
  uebertrageAufDom();
}

// Legacy-Kompatibilität: default-Export für buttonDisable
const buttonDisable = setDisableButton;
export default buttonDisable;
