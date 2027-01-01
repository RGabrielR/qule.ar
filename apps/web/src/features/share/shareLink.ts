import { copyText } from "../chat/copyText";

/**
 * Comparte una dirección de la app con el menú del sistema; si el navegador no lo tiene, la copia.
 * Se llama directo desde el toque: los navegadores solo abren el menú en respuesta a uno.
 */
export async function shareLink(title: string, path: string): Promise<"shared" | "copied" | "cancelled" | "failed"> {
  const url = new URL(path, window.location.origin).href;
  if (!navigator.share) return (await copyText(url)) ? "copied" : "failed";
  try {
    await navigator.share({ title, url });
    return "shared";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "failed";
  }
}
