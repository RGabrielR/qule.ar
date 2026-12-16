import { usingKeyboard } from "../../inputModality";

/**
 * Fila de respuestas sugeridas, al final de la charla y pegada al campo de texto. Se desliza de costado si no entran.
 *
 * Va adentro de la lista de mensajes: así no tapa ninguno ni cambia el alto del campo. Cuando empezás a escribir se
 * esconde pero deja su lugar (`hidden`), para que la charla no salte debajo del dedo.
 */
export function ReplySuggestions({ options, text, hidden, onPick }: {
  options: string[];
  /** Lo que hay en el campo. Si es una de las opciones tal cual, se puede cambiar por otra. */
  text: string;
  hidden: boolean;
  /** `focus`: si conviene llevar el foco al campo (teclado o mouse; con el dedo abriría el teclado en pantalla). */
  onPick: (reply: string, focus: boolean) => void;
}) {
  return (
    // aria-live: la lista de mensajes anuncia lo que llega, pero que no lea también todas las opciones
    <div className={`replies ${hidden ? "replies--hidden" : ""}`} role="group" aria-label="Respuestas sugeridas" aria-live="off">
      {options.map((reply) => (
        <button
          key={reply}
          type="button"
          className={`chip replies__pick ${text === reply ? "chip--on" : ""}`}
          aria-pressed={text === reply}
          // Si el teclado está abierto, que el toque no le saque el foco al campo y lo cierre
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(reply, usingKeyboard() || window.matchMedia("(hover: hover) and (pointer: fine)").matches)}
        >
          {reply}
        </button>
      ))}
    </div>
  );
}
