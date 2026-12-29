import { useEffect, useState } from "react";
import { api, getSocket } from "../../api";

/**
 * Cuántas personas te mandaron un toque que todavía no viste. Se actualiza cuando llega uno en vivo,
 * cuando abrís Toques (los marca como vistos y avisa con `mortero:toques`), cuando los ves en otro dispositivo
 * (`toques:seen`) y al volver la conexión, por si algo de eso pasó mientras tanto.
 */
export function useUnseenToques(enabled: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const refresh = () => {
      api<{ count: number }>("/toques/unseen").then((r) => { if (alive) setCount(r.count); }).catch(() => {});
    };
    refresh();
    const s = getSocket();
    let dropped = false;
    const onDrop = () => { dropped = true; };
    const onConnect = () => { if (dropped) { dropped = false; refresh(); } };
    s.on("toque", refresh);
    s.on("toques:seen", refresh);
    s.on("disconnect", onDrop);
    s.on("connect", onConnect);
    window.addEventListener("mortero:toques", refresh);
    return () => {
      alive = false;
      s.off("toque", refresh);
      s.off("toques:seen", refresh);
      s.off("disconnect", onDrop);
      s.off("connect", onConnect);
      window.removeEventListener("mortero:toques", refresh);
    };
  }, [enabled]);
  return count;
}
