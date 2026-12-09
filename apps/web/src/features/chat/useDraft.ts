import { useEffect, useRef, useState } from "react";

// Los borradores viven solo en memoria: no se guardan en el servidor ni en el disco.
const drafts = new Map<string, unknown>();

/**
 * Guarda el texto sin enviar de un chat mientras se navega a otra pantalla.
 * No persiste si `enabled` es false (por ejemplo, mientras se edita un mensaje).
 */
export function useDraft(key: string, enabled = true) {
  return useMemoryDraft(key, "", enabled);
}

export function useMemoryDraft<T>(key: string, empty: T, enabled = true) {
  const [draft, setDraft] = useState(() => (drafts.get(key) as T | undefined) ?? empty);
  const lastKey = useRef(key);

  useEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key;
      setDraft((drafts.get(key) as T | undefined) ?? empty);
      return;
    }
    if (!enabled) return;
    if (draft !== empty) drafts.set(key, draft);
    else drafts.delete(key);
  }, [key, draft, enabled, empty]);

  return [draft, setDraft] as const;
}
