import { useState } from "react";
import { inBatches } from "../../inBatches";
import { api, type ConversationSummary } from "../../api";
import { ReportDialog } from "../../components/ReportDialog";
import { dropFromGrid } from "../../pages/Nearby";
import { useTabData } from "../navigation/tabData";
import { ConversationActionDialog } from "./ConversationActionDialog";

export type ConversationAction = "remove" | "mute" | "block" | "report";
type Chat = Pick<ConversationSummary, "id" | "other" | "muted">;
type Selection =
  | { action: Exclude<ConversationAction, "mute">; chat: Chat }
  | { action: "remove-many"; chats: Chat[]; onDone?: () => void };

export function useConversationActions(onExit?: () => void) {
  const { refreshConversations, refreshAfterBlock, hideConversations } = useTabData();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [muteError, setMuteError] = useState(false);
  const [failed, setFailed] = useState<"remove" | "block" | null>(null);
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

  /**
   * En la bandeja, vaciar y bloquear son optimistas: el chat sale en el acto (sin recargarla ni perder el lugar) y el
   * pedido va por detrás. Si falla, el chat vuelve a su lugar y se avisa.
   * Desde adentro del chat se espera la respuesta antes de salir: si falla, lo avisa el diálogo y nadie se va creyendo
   * que bloqueó.
   */
  async function confirm() {
    if (!selection) return;
    if (selection.action === "remove-many") {
      try {
        await inBatches(selection.chats, (chat) => api(`/conversations/${chat.id}`, { method: "DELETE" }));
        const emptied = new Set(selection.chats.map((chat) => chat.id));
        hideConversations((c) => emptied.has(c.id));
        selection.onDone?.();
      } finally {
        refreshConversations("refresh");
      }
      return;
    }
    const { action, chat } = selection;
    const otherId = chat.other?.id;
    if (action !== "remove" && (action !== "block" || !otherId)) return;
    const request = () => action === "remove"
      ? api(`/conversations/${chat.id}`, { method: "DELETE" })
      : api("/blocks", { method: "POST", json: { userId: otherId } });
    const hide = () => hideConversations((c) => action === "remove" ? c.id === chat.id : c.other?.id === otherId);
    const refresh = () => {
      if (action === "remove") return void refreshConversations("refresh");
      if (otherId) dropFromGrid(otherId);
      refreshAfterBlock();
    };
    setFailed(null);
    if (onExit) {
      await request();
      hide();
      refresh();
      onExit();
      return;
    }
    const undo = hide();
    request().then(refresh, () => { undo(); setFailed(action); });
  }

  const dialog = selection?.action === "remove-many"
    ? <ConversationActionDialog action="remove" count={selection.chats.length} onConfirm={confirm} onClose={close} />
    : selection?.action === "report" && selection.chat.other
      ? <ReportDialog userId={selection.chat.other.id} name={selection.chat.other.name} onClose={close} />
      : selection && selection.action !== "report"
        ? <ConversationActionDialog action={selection.action} name={selection.chat.other?.name} onConfirm={confirm} onClose={close} />
        : null;
  const errorNotice = (muteError || failed) && (
    <div className="notice notice--error" role="alert">
      {failed === "remove" ? "No se pudo vaciar el chat. Probá de nuevo."
        : failed === "block" ? "No se pudo bloquear. Probá de nuevo."
        : "No se pudieron cambiar los avisos del chat. Probá de nuevo."}
    </div>
  );
  /** El chat que espera una confirmación (para que su fila se quede corrida mientras tanto). */
  return { act, actMany, dialog, errorNotice };
}
