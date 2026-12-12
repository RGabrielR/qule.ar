/**
 * Si lo último que se usó fue el teclado (y no el dedo o el mouse). Sirve para decidir dónde dejar el foco al abrir o
 * cerrar algo: con el teclado, en un control (para seguir navegando); con el dedo, en ningún lado, así Safari no le
 * dibuja el anillo de foco a la cruz o a la foto que se acaba de tocar.
 */
let keyboard = false;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (event) => {
    if (!event.metaKey && !event.altKey && !event.ctrlKey) keyboard = true;
  }, { capture: true });
  window.addEventListener("pointerdown", () => { keyboard = false; }, { capture: true });
}

export const usingKeyboard = () => keyboard;
