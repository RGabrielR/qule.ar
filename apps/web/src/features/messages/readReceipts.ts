import { READ_RECEIPT_LIMIT } from "@mortero/shared/realtime";
import { api, ApiError } from "../../api";

const READ_BATCH_MS = 250;
const READ_RETRY_DELAYS_MS = [500, 1_000];
type ReadBatch = { messageIds: string[]; beforeId?: string };

/** Con la app en segundo plano o el celular bloqueado, nadie está leyendo aunque el chat siga abierto. */
const isReading = () => document.visibilityState === "visible";

/**
 * Junta los "leído" de un chat y los manda de a tandas. Lo que llega mientras no se está mirando espera: se marca al
 * volver, o al abrir el chat de nuevo si se cerró antes.
 */
export function batchReadReceipts(conversationId: string) {
  const pendingIds = new Set<string>();
  let beforeId: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending = false;
  let closed = false;
  let deferredBatch: ReadBatch | undefined;
  const unseenIds = new Set<string>();
  let unseenBeforeId: string | undefined;

  async function sendBatch(batch: ReadBatch) {
    for (const delay of [...READ_RETRY_DELAYS_MS, null]) {
      try {
        const result = await api<{ changed?: boolean; receiptId?: string | null }>(`/conversations/${conversationId}/read`, {
          method: "POST", json: batch, keepalive: true,
        });
        window.dispatchEvent(new CustomEvent("mortero:read", { detail: { conversationId, ...result } }));
        return;
      } catch (error) {
        const retryable = !(error instanceof ApiError) || error.status >= 500 || [408, 429].includes(error.status);
        if (!retryable) return;
        if (delay === null) return batch;
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (sending || (!beforeId && !pendingIds.size)) return;

    const messageIds = [...pendingIds].slice(0, READ_RECEIPT_LIMIT);
    for (const id of messageIds) pendingIds.delete(id);
    const read = { messageIds, beforeId };
    beforeId = undefined;
    sending = true;
    const startedBeforeClose = !closed;
    void sendBatch(read).then((failedBatch) => {
      deferredBatch = failedBatch;
      sending = false;
      if (closed) {
        if (startedBeforeClose) restoreDeferredBatch();
        flush();
      } else if (beforeId || pendingIds.size) {
        restoreDeferredBatch();
        armTimer();
      }
    });
  }

  function restoreDeferredBatch() {
    if (!deferredBatch) return;
    const queuedIds = [...pendingIds];
    pendingIds.clear();
    for (const id of [...deferredBatch.messageIds, ...queuedIds]) pendingIds.add(id);
    beforeId ??= deferredBatch.beforeId;
    deferredBatch = undefined;
  }

  function armTimer() {
    if (!sending && timer === undefined && (beforeId || pendingIds.size)) {
      timer = setTimeout(flush, READ_BATCH_MS);
    }
  }

  function onVisibilityChange() {
    if (!isReading() || (!unseenBeforeId && !unseenIds.size)) return;
    restoreDeferredBatch();
    for (const id of unseenIds) pendingIds.add(id);
    beforeId = unseenBeforeId ?? beforeId;
    unseenIds.clear();
    unseenBeforeId = undefined;
    armTimer();
  }
  document.addEventListener("visibilitychange", onVisibilityChange);

  return {
    schedule(...messageIds: string[]) {
      if (!isReading()) {
        for (const id of messageIds) unseenIds.add(id);
        return;
      }
      restoreDeferredBatch();
      for (const id of messageIds) pendingIds.add(id);
      armTimer();
    },
    includeOlderMessages(oldestLoadedId: string) {
      if (!isReading()) {
        unseenBeforeId = oldestLoadedId;
        return;
      }
      restoreDeferredBatch();
      beforeId = oldestLoadedId;
      armTimer();
    },
    close() {
      if (closed) return;
      closed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      restoreDeferredBatch();
      flush();
    },
  };
}
