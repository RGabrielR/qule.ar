import net from "node:net";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";

/** Terminó una transacción (o no había): el último mensaje del protocolo es ReadyForQuery, con su estado. */
const idle = (out: Buffer) => out.length >= 6 && out[out.length - 6] === 0x5a && out[out.length - 1] !== 0x54;

/** El aviso que manda Postgres a cada conexión cuando lo reinician. */
function shutdownNotice() {
  const fields = Buffer.from("SFATAL\0VFATAL\0C57P01\0Mterminating connection due to administrator command\0\0");
  const head = Buffer.alloc(5);
  head.write("E");
  head.writeInt32BE(fields.length + 4, 1);
  return Buffer.concat([head, fields]);
}

/**
 * Solo para las pruebas: un Postgres (PGlite) al que se llega por la red, como en producción, y que se puede cortar.
 * PGlite atiende de a uno, así que cada conexión espera su turno, y lo conserva mientras dure su transacción.
 */
export async function startTestPostgres() {
  const db = new PGlite();
  await db.waitReady;
  const sockets = new Set<net.Socket>();
  let turn: Promise<void> = Promise.resolve();
  let down = false;

  const server = net.createServer((socket) => {
    if (down) return void socket.destroy();
    sockets.add(socket);
    let release: (() => void) | null = null;
    let started = false;
    let work: Promise<void> = Promise.resolve();
    const free = () => { release?.(); release = null; };
    socket.on("error", () => {});
    socket.on("close", () => {
      sockets.delete(socket);
      work = work.then(async () => {
        // Se fue en medio de una transacción: Postgres la deshace
        if (release) await db.exec("rollback").catch(() => {});
        free();
      });
    });
    socket.on("data", (data: Buffer) => {
      work = work.then(async () => {
        if (socket.destroyed) return;
        if (!started) {
          started = true;
          // Sin contraseña: autenticación aceptada y lista para consultas
          socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]));
          return;
        }
        if (data[0] === 0x58) return; // Terminate
        if (!release) {
          const before = turn;
          turn = new Promise((r) => { release = r; });
          await before;
        }
        const out = Buffer.from(await db.execProtocolRaw(data));
        if (!socket.destroyed) socket.write(out);
        if (idle(out)) free();
      });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));

  return {
    url: `postgres://prueba@127.0.0.1:${(server.address() as AddressInfo).port}/prueba`,
    connections: () => sockets.size,
    /** Como un reinicio: avisa, corta todas las conexiones y no acepta otras hasta `up`. */
    down() {
      down = true;
      const notice = shutdownNotice();
      for (const s of sockets) s.end(notice);
    },
    up() { down = false; },
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise((r) => server.close(r));
      await db.close();
    },
  };
}
