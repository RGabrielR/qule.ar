/**
 * Los datos de prueba borran lo que haya en la base. Esto es lo que impide correrlos en producción por error: hay que
 * decir a propósito que es el entorno de prueba, y aun así el dominio real no pasa nunca.
 */
export function whyNotSeed(env: { ENTORNO?: string; APP_URL?: string; SEED_PASSWORD?: string }, state: { people: number; others: number }, wipe: boolean) {
  if (env.ENTORNO !== "prueba") return "Falta ENTORNO=prueba. Estos datos son solo para el entorno de prueba.";
  let host = "";
  try {
    host = new URL(env.APP_URL ?? "").hostname.toLowerCase();
  } catch {
    return "APP_URL no es una dirección válida.";
  }
  if (host === "qule.ar" || host === "www.qule.ar") return "APP_URL apunta a producción: acá no se cargan datos de prueba.";
  if ((env.SEED_PASSWORD ?? "").length < 12) return "Falta SEED_PASSWORD, de 12 caracteres o más: es la contraseña de las cuentas de prueba.";
  // Un entorno de prueba nunca llega a esta cantidad: si la hay, es otra base
  if (state.others > 1000) return `Hay ${state.others} cuentas que no son de prueba: esta base no parece la del entorno de prueba.`;
  if (state.people > 0 && !wipe) return `Ya hay ${state.people} cuentas. Para borrar todo y empezar de cero, agregá --borrar-todo.`;
  return null;
}
