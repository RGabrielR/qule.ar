import { useEffect, useState } from "react";
import { api, getSocket, type Toque } from "../../api";

/**
 * Los toques que te mandaron. Al verlos se marcan como vistos y, si llega uno con la pestaña abierta, aparece solo. Con la
 * app en segundo plano espera a que vuelvas: si no, quedaría como visto uno que nadie miró.
 * Los que eran nuevos siguen marcados hasta que salís de la pantalla.
 */
export function useToqueList(): Toque[] | null {
  const [list, setList] = useState<Toque[] | null>(null);
  useEffect(() => {
    let alive = true;
    let waiting = false;
    let last = 0;
    const fresh = new Map<string, string>(); // persona → fecha del toque nuevo
    const load = () => {
      if (document.hidden) { waiting = true; return; }
      waiting = false;
      const turn = ++last;
      api<Toque[]>("/toques").then((toques) => {
        if (!alive || turn !== last) return;
        for (const t of toques) if (t.unseen) fresh.set(t.id, t.at);
        setList(toques.map((t) => ({ ...t, unseen: fresh.get(t.id) === t.at })));
        // Siempre, aunque ninguno de la lista sea nuevo: el número puede contar uno que acá ya no se muestra
        api("/toques/seen", { method: "POST" }).then(() => window.dispatchEvent(new Event("mortero:toques"))).catch(() => {});
      }).catch(() => { if (alive) setList((l) => l ?? []); });
    };
    const onVisible = () => { if (waiting && !document.hidden) load(); };
    load();
    const s = getSocket();
    s.on("toque", load);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      s.off("toque", load);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return list;
}
