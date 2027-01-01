import { api, ApiError, getSocket } from "../../api";

/** Los pedidos que vienen juntos en /start, y dónde está cada uno. */
const PIECES = { "/groups": "groups", "/invites": "invites", "/conversations": "conversations", "/toques/unseen": "toques" } as const;
export type StartPath = keyof typeof PIECES;

/** Cuánto se espera, como mucho, a la conexión en vivo antes de pedir igual. */
const SOCKET_WAIT_MS = 2_500;

/**
 * Al abrir la app, grupos, invitaciones, bandeja y toques se traen en un solo pedido. `first` da la parte de cada uno
 * la primera vez; después (o si el pedido junto falla) cada lista se pide sola, como siempre.
 *
 * Si la pantalla de entrada no los necesita, se piden cuando ya está la conexión en vivo: así la pantalla va primero, y
 * no hace falta pedirlos de nuevo por si algo cambió entre el pedido y la conexión. `shown` avisa que la pantalla ya
 * pidió lo suyo: en un celular lento, la conexión puede estar lista antes. `hurry` corta la espera.
 */
export function createStartData(wait: boolean) {
  const taken = new Set<StartPath>();
  let pending: Promise<Record<string, unknown>> | null = null;
  let hurry = () => {};
  let shown = () => {};
  const onScreen = new Promise<void>((resolve) => { shown = resolve; });
  const ready = wait
    ? new Promise<void>((resolve) => { hurry = resolve; })
    : Promise.resolve();

  function start() {
    if (wait) {
      const socket = getSocket();
      const connected = () => { void onScreen.then(hurry); };
      const timer = setTimeout(hurry, SOCKET_WAIT_MS);
      if (socket.connected) connected();
      else socket.once("connect", connected);
      void ready.then(() => {
        clearTimeout(timer);
        socket.off("connect", connected);
      });
    }
    return ready.then(() => api<Record<string, unknown>>("/start", { cache: "no-store" }));
  }

  return {
    async first<T>(path: StartPath, signal?: AbortSignal): Promise<T> {
      const alone = () => api<T>(path, { signal, cache: "no-store" });
      if (taken.has(path)) return alone();
      taken.add(path);
      try {
        return (await (pending ??= start()))[PIECES[path]] as T;
      } catch (error) {
        // Sin sesión o sin permiso, pedirlo solo daría lo mismo
        if (error instanceof ApiError && [401, 403].includes(error.status)) throw error;
        return alone();
      }
    },
    hurry: () => hurry(),
    shown: () => shown(),
  };
}

export type StartData = ReturnType<typeof createStartData>;
