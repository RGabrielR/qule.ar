import { useCallback, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { backdropClick } from "./backdropClick";
import { DialogFocus } from "./DialogFocus";
import { useSheetExit } from "./useSheetExit";

/**
 * Hoja modal de verdad: `<dialog>` con `showModal()`, que deja el fondo inerte y atrapa el foco sin depender de un
 * trap casero. Mantiene la animación de salida de `useSheetExit` y devuelve el foco a quien la abrió (DialogFocus).
 * El contenido puede ser una función para recibir `close()` (que anima la salida antes de desmontar).
 */
export function ModalSheet({
  labelledBy,
  onClose,
  sheetClassName = "",
  closeDisabled = false,
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  sheetClassName?: string;
  closeDisabled?: boolean;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { close, backdrop } = useSheetExit(onClose);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const requestClose = useCallback(() => {
    if (!closeDisabled) close();
  }, [close, closeDisabled]);

  // El diálogo nativo ya vuelve inerte el fondo, pero al tabular más allá del último control Chrome puede pasar
  // el foco al documento un instante: envolvemos el Tab para que nunca salga de la hoja.
  function onKeyDown(event: ReactKeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const items = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.getClientRects().length > 0 && !element.closest("[inert]"));
    if (!items.length) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === dialog || !dialog.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !dialog.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      className="sheet-dialog"
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onKeyDown={onKeyDown}
    >
      <div className="sheet-backdrop" {...backdrop} {...backdropClick(requestClose)}>
        <div className={`sheet ${sheetClassName}`.trim()} onClick={(event) => event.stopPropagation()}>
          <DialogFocus onClose={requestClose} />
          {typeof children === "function" ? children(close) : children}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
