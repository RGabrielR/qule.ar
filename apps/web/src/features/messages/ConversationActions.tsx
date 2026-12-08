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
   * En la bandeja, vaciar y bloquear son optimistas: el chat sale en el acto (sin recargarla ni perder el lugar) y el
   * pedido va por detrás. Si falla, el chat vuelve a su lugar y se avisa.
   * Desde adentro del chat se espera la respuesta antes de salir: si falla, lo avisa el diálogo y nadie se va creyendo
   * que bloqueó.
   */
  async function confirm() {
    if (!selection) return;
    const { action, chat } = selection;
    const otherId = chat.other?.id;
    if (action !== "remove" && (action !== "block" || !otherId)) return;
    const request = () => action === "remove"
      ? api(`/conversations/${chat.id}`, { method: "DELETE" })
      : api("/blocks", { method: "POST", json: { userId: otherId } });
    const hide = () => hideConversations((c) => action === "remove" ? c.id === chat.id : c.other?.id === otherId);
    const refresh = () => { if (action === "remove") refreshConversations("refresh"); else refreshAfterBlock(); };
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
