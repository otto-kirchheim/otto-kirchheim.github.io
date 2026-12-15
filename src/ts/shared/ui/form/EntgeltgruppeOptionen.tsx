import { ENTGELTGRUPPEN } from '@otto-kirchheim/nebengeld-shared';

import { angebotenSerien } from './entgeltgruppeAuswahl';

type EntgeltgruppeOptionenProps = {
  /** Nur diese Serie (erste Ziffer) anbieten; ohne Angabe oder bei unbekannter Serie alle Serien als Gruppen. */
  serie?: string;
  /** Aktuell gespeicherter Wert: steht er nicht in der Liste, bleibt er als eigene Option erhalten statt zu verschwinden. */
  aktuell?: string;
  /** Leere, nicht überschreibbare Altwert-Gruppe für `setzeEntgeltgruppeWert` (Felder, deren Wert erst nach dem Rendern gesetzt wird). */
  altwertPlatz?: boolean;
};

/**
 * `<option>`-Liste der Entgeltgruppen aus `shared` (`ENTGELTGRUPPEN`) für ein `<select>`/`DBSelect`. Eine Serie wird flach
 * angezeigt, mehrere Serien als `<optgroup>`. Die leere Option liefert der Aufrufer (Pflichtfeld mit Platzhalter oder
 * optionales Feld mit „Keine Angabe“).
 *
 * @param props - `serie`, `aktuell`, `altwertPlatz`.
 */
export default function EntgeltgruppeOptionen({ serie, aktuell, altwertPlatz }: EntgeltgruppeOptionenProps) {
  const serien = angebotenSerien(serie);
  const gelistet = serien.some(s => ENTGELTGRUPPEN[s].includes(aktuell ?? ''));

  return (
    <>
      {aktuell && !gelistet ? <option value={aktuell}>{aktuell}</option> : null}
      {serien.length === 1
        ? ENTGELTGRUPPEN[serien[0]].map(wert => (
            <option key={wert} value={wert}>
              {wert}
            </option>
          ))
        : serien.map(s => (
            <optgroup key={s} label={`${s}xx`}>
              {ENTGELTGRUPPEN[s].map(wert => (
                <option key={wert} value={wert}>
                  {wert}
                </option>
              ))}
            </optgroup>
          ))}
      {altwertPlatz ? <optgroup data-altwert="" label="Bisheriger Wert" /> : null}
    </>
  );
}
