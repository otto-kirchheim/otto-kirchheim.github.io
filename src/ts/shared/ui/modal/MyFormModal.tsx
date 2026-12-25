import { type FC, useRef } from 'react';

import type { TMyModal } from '@/types';
import MyDialog from '@/shared/ui/modal/MyDialog';
import MyEditorFooter from '@/shared/ui/modal/MyEditorFooter';
import MyModalHeader from '@/shared/ui/modal/MyModalHeader';
import { DBNotification } from '@db-ux/react-core-components';

/** Mindestabstand zwischen zwei Absenden desselben Formulars; ein Doppelklick liegt weit darunter. */
const SUBMIT_SPERRE_MS = 600;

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
  const letztesAbsenden = useRef(0);

  /**
   * Gibt das Absenden nur frei, wenn das letzte mindestens `SUBMIT_SPERRE_MS` zurückliegt. Ein Doppelklick auf
   * "Hinzufügen" legte sonst zwei Einträge an (bei EWT sogar zwei verschiedene Tage, weil der Tag nach dem ersten
   * Eintrag weiterspringt).
   *
   * @param event - Submit-Event des Formulars.
   */
  const absenden: typeof onSubmit = event => {
    const jetzt = Date.now();
    if (jetzt - letztesAbsenden.current < SUBMIT_SPERRE_MS) {
      event.preventDefault();
      return;
    }
    letztesAbsenden.current = jetzt;
    onSubmit(event);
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
