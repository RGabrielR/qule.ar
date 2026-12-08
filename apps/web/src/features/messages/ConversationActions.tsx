import { useState } from "react";
import { api, type ConversationSummary } from "../../api";
import { ReportDialog } from "../../components/ReportDialog";
import { useTabData } from "../navigation/tabData";
import { ConversationActionDialog } from "./ConversationActionDialog";

export type ConversationAction = "remove" | "mute" | "block" | "report";
type Chat = Pick<ConversationSummary, "id" | "other" | "muted">;

export function useConversationActions(onExit?: () => void) {
  const { refreshConversations, refreshAfterBlock, hideConversations } = useTabData();
  const [selection, setSelection] = useState<{ action: Exclude<ConversationAction, "mute">; chat: Chat } | null>(null);
  const [muteError, setMuteError] = useState(false);
  const [failed, setFailed] = useState<"remove" | "block" | null>(null);
  const close = () => setSelection(null);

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

  /**
   * Vaciar y bloquear son optimistas: el chat sale de la bandeja en el acto (sin recargarla ni perder el lugar) y el
   * pedido va por detrás. Si falla, el chat vuelve a su lugar y se avisa.
   */
  async function confirm() {
    if (!selection) return;
    const { action, chat } = selection;
    setFailed(null);
    if (action === "remove") {
      const undo = hideConversations((c) => c.id === chat.id);
      onExit?.();
      api(`/conversations/${chat.id}`, { method: "DELETE" }).then(
        () => refreshConversations("refresh"),
        () => { undo(); setFailed("remove"); },
      );
    } else if (action === "block" && chat.other) {
      const otherId = chat.other.id;
      const undo = hideConversations((c) => c.other?.id === otherId);
      onExit?.();
      api("/blocks", { method: "POST", json: { userId: otherId } }).then(
        () => refreshAfterBlock(),
        () => { undo(); setFailed("block"); },
      );
    }
  }

  const dialog = selection?.action === "report" && selection.chat.other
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
  return { act, dialog, errorNotice };
}
