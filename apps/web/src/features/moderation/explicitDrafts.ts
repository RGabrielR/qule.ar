import { useEffect, useState } from "react";

/** Lo que se va marcando antes de mandar la tanda: id de la foto → si es explícita. */
export type Drafts = Record<string, boolean>;

/** Máximo de fotos por pedido (el mismo que acepta el API en POST /admin/explicit). */
export const BATCH_MAX = 100;

const read = (key: string): Drafts => {
  try {
    return (JSON.parse(sessionStorage.getItem(key) ?? "null") as Drafts | null) ?? {};
  } catch {
    return {};
  }
};

/**
 * La tanda sin mandar queda en esta pestaña del navegador (solo los id y la marca), así no se pierde al salir de la
 * pantalla sin querer. Va con el id de quien modera: si en la misma pestaña entra otra cuenta, no la hereda.
 */
export function useExplicitDrafts(userId: string) {
  const key = `qule:fotos-tapadas:${userId}`;
  const [drafts, setDrafts] = useState<Drafts>(() => read(key));
  useEffect(() => {
    try {
      if (Object.keys(drafts).length) sessionStorage.setItem(key, JSON.stringify(drafts));
      else sessionStorage.removeItem(key);
    } catch { /* sin almacenamiento, la tanda vive mientras la pantalla esté abierta */ }
  }, [key, drafts]);
  return [drafts, setDrafts] as const;
}
