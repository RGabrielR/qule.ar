import type { Pool } from "pg";

/** Un corte tira todas las conexiones juntas: con un renglón cada tanto en el log alcanza. */
const LOG_EVERY_MS = 5_000;

/**
 * Que un corte de la base (un reinicio, por ejemplo) no tire abajo el proceso del API.
 *
 * Cuando se corta una conexión, pg emite "error". Si nadie lo escucha, Node cierra el proceso, y con él todos
 * los chats abiertos. Alcanza con escucharlo: pg descarta esa conexión y abre otra en la próxima consulta.
 * Las consultas que estaban en curso fallan igual, y ese error le llega a quien las pidió.
 */
export function surviveDisconnects(pool: Pool) {
  let lastLog = 0;
  // Se escucha en cada conexión, no solo en el pool: el pool no avisa de las que están en medio de una transacción
  pool.on("connect", (client) => {
    client.on("error", (e: Error) => {
      if (Date.now() - lastLog < LOG_EVERY_MS) return;
      lastLog = Date.now();
      console.error("Se cortó una conexión con la base:", e.message);
    });
  });
  // El de las conexiones en reposo sale también por acá. Ya quedó anotado arriba.
  pool.on("error", () => {});
}
