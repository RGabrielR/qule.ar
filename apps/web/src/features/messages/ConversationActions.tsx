import { useState } from "react";
import { api, type ConversationSummary } from "../../api";
import { ReportDialog } from "../../components/ReportDialog";
import { useTabData } from "../navigation/tabData";
import { ConversationActionDialog } from "./ConversationActionDialog";

/** Cuántos pedidos salen a la vez al silenciar o vaciar varios chats seleccionados. */
const BATCH = 4;

/**
 * Hace `run` con cada chat, pero de a BATCH a la vez: con "Seleccionar todos" pueden ser más de cien chats, y
 * mandarlos todos juntos le pega de golpe al servidor (y lo frena el límite de pedidos). Si alguno falla, falla todo.
 */
async function inBatches<T>(items: T[], run: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += BATCH) {
    await Promise.all(items.slice(i, i + BATCH).map(run));
  }
}

export type ConversationAction = "remove" | "mute" | "block" | "report";
type Chat = Pick<ConversationSummary, "id" | "other" | "muted">;
type Selection =
  | { action: Exclude<ConversationAction, "mute">; chat: Chat }
  | { action: "remove-many"; chats: Chat[]; onDone?: () => void };

export function useConversationActions(onExit?: () => void) {
  const { refreshConversations, refreshAfterBlock } = useTabData();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [muteError, setMuteError] = useState(false);
  const close = () => setSelection(null);

  async function setMuted(chats: Chat[], muted: boolean) {
    await inBatches(chats, (chat) => api(`/conversations/${chat.id}/notifications`, { method: "PUT", json: { muted } }));
  }

  async function act(action: ConversationAction, chat: Chat, onMuted?: (muted: boolean) => void) {
    setMuteError(false);
    if (action !== "mute") {
      setSelection({ action, chat });
      return;
    }
    try {
      const { muted } = await api<{ muted: boolean }>(`/conversations/${chat.id}/notifications`, {
        method: "PUT", json: { muted: !chat.muted },
      });
      onMuted?.(muted);
      refreshConversations("refresh");
    } catch {
      setMuteError(true);
    }
  }

  /** Varios chats seleccionados: silenciar (o volver a avisar, si ya estaban todos en silencio) o vaciar. */
  async function actMany(action: "mute" | "remove", chats: Chat[], onDone?: () => void) {
    setMuteError(false);
    if (action === "remove") {
      setSelection({ action: "remove-many", chats, onDone });
      return;
    }
    try {
      await setMuted(chats, !chats.every((chat) => chat.muted));
      onDone?.();
    } catch {
      setMuteError(true);
    } finally {
      refreshConversations("refresh");
    }
  }

  async function confirm() {
    if (!selection) return;
    if (selection.action === "remove-many") {
      try {
        await inBatches(selection.chats, (chat) => api(`/conversations/${chat.id}`, { method: "DELETE" }));
        selection.onDone?.();
      } finally {
        refreshConversations("refresh");
      }
      return;
    }
    const { action, chat } = selection;
    if (action === "remove") {
      await api(`/conversations/${chat.id}`, { method: "DELETE" });
      refreshConversations("refresh");
      onExit?.();
    } else if (action === "block" && chat.other) {
      await api("/blocks", { method: "POST", json: { userId: chat.other.id } });
      refreshAfterBlock();
      onExit?.();
    }
  }

  const dialog = selection?.action === "remove-many"
    ? <ConversationActionDialog action="remove" count={selection.chats.length} onConfirm={confirm} onClose={close} />
    : selection?.action === "report" && selection.chat.other
      ? <ReportDialog userId={selection.chat.other.id} name={selection.chat.other.name} onClose={close} />
      : selection && selection.action !== "report"
        ? <ConversationActionDialog action={selection.action} name={selection.chat.other?.name} onConfirm={confirm} onClose={close} />
        : null;
  const errorNotice = muteError && (
    <div className="notice notice--error" role="alert">No se pudieron cambiar los avisos del chat. Probá de nuevo.</div>
  );
  /** El chat que espera una confirmación (para que su fila se quede corrida mientras tanto). */
  const pendingId = selection && "chat" in selection ? selection.chat.id : null;
  return { act, actMany, dialog, errorNotice, pendingId };
}
