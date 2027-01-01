import { cleanHandle, isHandle } from "@mortero/shared/handle";
import { useEffect, useState } from "react";
import { api, ApiError, type Author } from "../../api";

/** Espera a que se termine de escribir: cada búsqueda cuenta para el límite por hora. */
const WAIT_MS = 500;
type Result = { handle: string; person: Author | null; error: string };

/**
 * La persona con el usuario que se escribió entero en Mensajes (`@fede_ba`), aunque nunca hayan hablado.
 * Solo con la arroba adelante y por coincidencia exacta: no hay sugerencias, para que no sirva para ver quién está en la app.
 */
export function useHandleSearch(query: string) {
  const written = query.trim();
  const handle = written.startsWith("@") && isHandle(cleanHandle(written)) ? cleanHandle(written) : "";
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!handle) return;
    let live = true;
    const done = (person: Author | null, error = "") => { if (live) setResult({ handle, person, error }); };
    const timer = setTimeout(() => {
      api<Author>(`/handles/${handle}`).then((person) => done(person))
        // Que no exista no es un error: la lista ya dice que no hay resultados
        .catch((e) => done(null, e instanceof ApiError ? (e.status === 404 ? "" : e.message) : "No se pudo buscar. Probá de nuevo."));
    }, WAIT_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [handle]);

  const current = handle && result?.handle === handle ? result : null;
  return { person: current?.person ?? null, error: current?.error ?? "", missing: Boolean(current && !current.person && !current.error), searching: Boolean(handle) && !current };
}
