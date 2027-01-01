import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { test } from "node:test";
import { DM_EVENTS, SOCKET_ERRORS, SOCKET_RETRY_ERRORS } from "@mortero/shared/realtime";
import { io, type Socket } from "socket.io-client";
import { startTestPostgres } from "./testPostgres.js";

const connected = (s: Socket) => new Promise<void>((r) => s.once("connect", r));
const rejected = (s: Socket) => new Promise<Error>((r) => s.once("connect_error", r));

test("si la base se corta, el chat en vivo no cierra el proceso y la app puede volver a entrar", { timeout: 60_000 }, async (t) => {
  const postgres = await startTestPostgres();
  process.env.DATABASE_URL = postgres.url;
  process.env.DATA_KEY = randomBytes(32).toString("base64");
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  const { auth } = await import("./auth.js");
  const { attachRealtime } = await import("./realtime.js");
  await runMigrations();

  const { headers, response } = await auth.api.signUpEmail({
    body: { name: "Ana", email: "ana@example.test", password: randomBytes(12).toString("hex") }, returnHeaders: true,
  });
  await db.insert(schema.profile).values({ userId: response.user.id, displayName: "Ana", birthdate: "1990-01-02" });
  const cookie = headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

  const server = createServer();
  attachRealtime(server, { publishQueued: false });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const open = () => io(url, { path: "/socket.io", transports: ["websocket"], extraHeaders: { cookie }, forceNew: true, reconnection: false });
  const before = open();
  t.after(async () => {
    before.disconnect();
    server.closeAllConnections();
    server.close();
    await closeDb();
    await postgres.close();
  });
  t.mock.method(console, "error", () => {});
  await connected(before);
  await wait(200); // que termine de entrar a sus grupos

  postgres.down();
  await wait(100);
  // Quien ya estaba adentro sigue conectado, aunque escriba
  before.emit(DM_EVENTS.typing, { conversationId: "no-existe" });
  await wait(100);
  // Quien entra justo ahora recibe un error que la app sabe reintentar
  const during = open();
  t.after(() => during.disconnect());
  const err = await rejected(during);
  assert.equal(err.message, SOCKET_ERRORS.closed);
  assert.ok(SOCKET_RETRY_ERRORS.includes(err.message));
  assert.ok(before.connected);

  postgres.up();
  during.connect();
  await connected(during);
});
