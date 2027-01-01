import { useEffect, useRef, useState } from "react";

/** Los navegadores no siempre ponen el tipo de las fotos HEIC: también se mira la extensión. */
const isPhoto = (file: File) => file.type.startsWith("image/") || /\.hei[cf]$/i.test(file.name);

/**
 * Las fotos copiadas. Al copiar texto o celdas de algunos programas viene además una imagen de lo copiado: ahí lo que
 * se quiere pegar es el texto. Copiar un archivo también trae texto, pero es solo su nombre.
 */
function copiedPhotos(data: DataTransfer) {
  const photos = [...data.files].filter(isPhoto);
  const names = new Set(photos.map((file) => file.name));
  const text = data.getData("text/plain").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return text.every((line) => names.has(line.split(/[\\/]/).pop()!)) ? photos : [];
}

/**
 * Mandar fotos desde la compu: pegar (Ctrl + V o ⌘ + V) o arrastrar archivos a cualquier parte de la ventana mientras
 * el chat está abierto. Solo avisa qué foto se eligió: antes de mandarla se confirma (PhotoPreviewDialog).
 * Devuelve si hay un archivo arrastrándose, para mostrar dónde soltarlo.
 */
export function usePastedPhoto({ enabled, onPhoto, onError }: {
  enabled: boolean;
  /** `chosen`: cuántas fotos eligió. Va de a una, así que se queda con la primera. */
  onPhoto: (photo: File, chosen: number) => void;
  onError: (message: string) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const latest = useRef({ enabled, onPhoto, onError });
  latest.current = { enabled, onPhoto, onError };

  useEffect(() => {
    let timer = 0;
    // Una imagen de la misma página también se arrastra como archivo: no es para mandar
    let fromPage = false;
    // Hace falta que se pueda escribir en el chat, y que no haya nada abierto encima
    const ready = () => latest.current.enabled && Boolean(document.querySelector("form.composer"))
      && !document.querySelector('[role="dialog"], dialog[open]');
    const hasFiles = (event: DragEvent) => !fromPage && Boolean(event.dataTransfer?.types.includes("Files"));
    const stop = () => {
      window.clearTimeout(timer);
      setDragging(false);
    };

    const onPaste = (event: ClipboardEvent) => {
      if (!ready() || !event.clipboardData) return;
      const photos = copiedPhotos(event.clipboardData);
      if (!photos.length) return;
      event.preventDefault();
      latest.current.onPhoto(photos[0], photos.length);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      // Sin esto, soltar el archivo lo abre en la pestaña y se pierde el chat
      event.preventDefault();
      const accepts = ready();
      event.dataTransfer!.dropEffect = accepts ? "copy" : "none";
      if (!accepts) return;
      setDragging(true);
      // dragover se repite mientras el archivo está encima: cuando deja de llegar, se fue o se canceló
      window.clearTimeout(timer);
      timer = window.setTimeout(stop, 500);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      stop();
      if (!ready()) return;
      const photos = [...event.dataTransfer!.files].filter(isPhoto);
      if (photos.length) latest.current.onPhoto(photos[0], photos.length);
      else latest.current.onError("Solo se pueden mandar fotos.");
    };
    const onDragStart = () => { fromPage = true; };
    const onDragEnd = () => { fromPage = false; };

    document.addEventListener("paste", onPaste);
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("drop", onDrop);
    document.addEventListener("dragstart", onDragStart);
    document.addEventListener("dragend", onDragEnd);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("drop", onDrop);
      document.removeEventListener("dragstart", onDragStart);
      document.removeEventListener("dragend", onDragEnd);
    };
  }, []);

  return dragging;
}

/** El atajo para pegar, como figura en el teclado de cada compu. */
export const PASTE_KEYS = /mac/i.test(navigator.platform) ? "⌘ + V" : "Ctrl + V";
