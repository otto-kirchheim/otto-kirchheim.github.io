import { type FC, useRef } from 'react';

import type { TMyModal } from '@/types';
import MyDialog from '@/shared/ui/modal/MyDialog';
import MyEditorFooter from '@/shared/ui/modal/MyEditorFooter';
import MyModalHeader from '@/shared/ui/modal/MyModalHeader';
import { DBNotification } from '@db-ux/react-core-components';

/** Mindestdauer der Sperre nach dem Absenden; ein Doppelklick liegt darunter. */
const SUBMIT_SPERRE_MS = 400;

/**
 * Dialog mit Eingaben: ein `DBDialog` in einem `form`. Der `<dialog>` liegt im Formular, deshalb gehoeren Submit-Knoepfe in
 * Header-/Footer-Slot trotzdem zum Formular.
 * Ohne eigenen `Header`/`Footer` kommen `MyModalHeader` und `MyEditorFooter` zum Einsatz; `errorMessage` erscheint als kritische Meldung ueber dem Inhalt.
 *
 * @param props - Modal-Props (`TMyModal`): `myRef` und `onSubmit` gehoeren zum `form`, dazu `title`, `size`, `helpContext`, `Header`, `Footer`, `submitText`, `customButtons`, `errorMessage`, `children`.
 */
const MyFormModal: FC<TMyModal<HTMLFormElement>> = ({
  size,
  myRef,
  onSubmit,
  title,
  helpContext,
  Header,
  children,
  Footer,
  submitText,
  customButtons,
  errorMessage,
}) => {
  const gesperrt = useRef(false);

  /**
   * Gibt das Absenden nur frei, wenn das vorige fertig ist und mindestens `SUBMIT_SPERRE_MS` zurückliegt; solange
   * sind die Submit-Knöpfe deaktiviert. Ein Doppelklick auf "Hinzufügen" legte sonst zwei Einträge an (bei EWT sogar
   * zwei verschiedene Tage, weil der Tag nach dem ersten Eintrag weiterspringt).
   *
   * @param event - Submit-Event des Formulars.
   */
  const absenden: typeof onSubmit = event => {
    if (gesperrt.current) {
      event.preventDefault();
      return;
    }
    gesperrt.current = true;
    // `DBLoadingButton` (Login) bleibt aussen vor: React verwaltet sein `disabled`, ein Freigeben hier wuerde den
    // Ladezustand aushebeln.
    const knoepfe = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[type="submit"]:not([data-react-loading])'),
    ].filter(knopf => !knopf.disabled);
    const fokussiert = knoepfe.find(knopf => knopf === document.activeElement);
    for (const knopf of knoepfe) knopf.disabled = true;

    const mindestzeit = new Promise(resolve => setTimeout(resolve, SUBMIT_SPERRE_MS));
    let ergebnis: unknown;
    try {
      ergebnis = onSubmit(event) as unknown;
    } finally {
      void Promise.all([ergebnis, mindestzeit]).finally(() => {
        gesperrt.current = false;
        for (const knopf of knoepfe) knopf.disabled = false;
        // Deaktivieren nimmt dem Knopf den Fokus; nur zurueckgeben, wenn er nicht inzwischen woanders ist.
        const aktiv = document.activeElement;
        if (fokussiert && (!aktiv || aktiv === document.body || aktiv.tagName === 'DIALOG')) fokussiert.focus();
      });
    }
  };

  return (
    <form ref={myRef} onSubmit={absenden}>
      <MyDialog
        size={size}
        header={Header ?? <MyModalHeader title={title} helpContext={helpContext} />}
        footer={Footer ?? <MyEditorFooter submitText={submitText} customButtons={customButtons} />}
      >
        {errorMessage && (
          <DBNotification semantic="critical" role="alert" className="dialog-fehler">
            {errorMessage}
          </DBNotification>
        )}
        {children}
      </MyDialog>
    </form>
  );
};

export default MyFormModal;
