import { useEffect, useRef, useState } from "react";
import type { ReactionSummary } from "../../reactions";
import { isNewYear } from "./christmas";
import { StarShower } from "./StarShower";

/** Entre una lluvia y la siguiente por brindis ajenos: con mucha gente brindando, si no, no pararía nunca. */
const REST_MS = 30_000;

/**
 * Brindis contagia: el 31 y el 1, cuando vos o alguien más reacciona con las copas en la charla abierta, caen unas
 * estrellitas en tu pantalla. Los brindis que ya estaban al abrir, o al cargar mensajes viejos, no cuentan.
 */
export function ToastShower({ messages, myId }: { messages: { id: string; reactions?: ReactionSummary[] }[]; myId?: string }) {
  const seen = useRef(new Map<string, string[]>());
  const lastAt = useRef(0);
  const [shower, setShower] = useState(0);

  useEffect(() => {
    if (!isNewYear()) return;
    let mine = false;
    let others = false;
    for (const m of messages) {
      const by = m.reactions?.find((r) => r.kind === "brindis")?.by ?? [];
      const before = seen.current.get(m.id);
      seen.current.set(m.id, by);
      if (!before) continue;
      for (const id of by) {
        if (before.includes(id)) continue;
        if (id === myId) mine = true;
        else others = true;
      }
    }
    const now = performance.now();
    if (mine || (others && (!lastAt.current || now - lastAt.current > REST_MS))) {
      lastAt.current = now;
      setShower((n) => n + 1);
    }
  }, [messages, myId]);

  return shower ? <StarShower key={shower} /> : null;
}
