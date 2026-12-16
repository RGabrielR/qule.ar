/**
 * Copia un texto al portapapeles. Primero con la API del navegador; si no está (o la bloquea, como pasa en algunos
 * navegadores fuera de HTTPS o en versiones viejas de iOS), con un campo escondido. Devuelve si se pudo.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    field.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      field.remove();
    }
  }
}
