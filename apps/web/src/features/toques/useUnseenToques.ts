import { useEffect, useState } from "react";
import { getSocket } from "../../api";
import type { StartData } from "../navigation/startData";

/**
 * Cuántas personas te mandaron un toque que todavía no viste. Se actualiza cuando llega uno en vivo
 * y cuando abrís Toques (que los marca como vistos y avisa con `mortero:toques`).
 */
export function useUnseenToques(enabled: boolean, start: StartData) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let latest = 0;
    const refresh = () => {
      // Solo cuenta la respuesta del último pedido: el de la apertura puede llegar después de haber abierto Toques
      const request = ++latest;
      start.first<{ count: number }>("/toques/unseen").then((r) => { if (request === latest) setCount(r.count); }).catch(() => {});
    };
    refresh();
    const s = getSocket();
    s.on("toque", refresh);
    window.addEventListener("mortero:toques", refresh);
    return () => {
      latest = -1;
      s.off("toque", refresh);
      window.removeEventListener("mortero:toques", refresh);
    };
  }, [enabled, start]);
  return count;
}
