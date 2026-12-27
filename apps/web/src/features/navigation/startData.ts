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
 * no hace falta pedirlos de nuevo por si algo cambió entre el pedido y la conexión. `hurry` corta esa espera.
 */
export function createStartData(wait: boolean) {
  const taken = new Set<StartPath>();
  let pending: Promise<Record<string, unknown>> | null = null;
  let hurry = () => {};
  const ready = wait
    ? new Promise<void>((resolve) => { hurry = resolve; })
    : Promise.resolve();

  function start() {
    if (wait) {
      const socket = getSocket();
      if (socket.connected) hurry();
      else {
        const timer = setTimeout(hurry, SOCKET_WAIT_MS);
        socket.once("connect", hurry);
        void ready.then(() => {
          clearTimeout(timer);
          socket.off("connect", hurry);
        });
      }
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
  };
}

export type StartData = ReturnType<typeof createStartData>;
