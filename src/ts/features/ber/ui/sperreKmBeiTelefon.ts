import istTelefonLre from '../model/istTelefonLre';

/**
 * Sperrt und leert das km-Feld, solange ein Telefonanruf (LRE 3) gewählt ist.
 *
 * @param form - Formular mit LRE-Auswahl (`#LRE`) und km-Feld.
 * @param kmId - Id des km-Feldes.
 */
export default function sperreKmBeiTelefon(form: HTMLElement, kmId: string): void {
  const lre = form.querySelector<HTMLSelectElement>('#LRE');
  const km = form.querySelector<HTMLInputElement>(`#${kmId}`);
  if (!lre || !km) return;

  /** Übernimmt die Auswahl in den Zustand des km-Feldes. */
  const anwenden = (): void => {
    km.disabled = istTelefonLre(lre.value);
    if (km.disabled) km.value = '';
  };
  lre.addEventListener('change', anwenden);
  anwenden();
}
