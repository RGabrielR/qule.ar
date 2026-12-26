import { useState } from "react";
import { api, type GroupInfo } from "../../api";
import { LeaveGroupDialog } from "../groups/LeaveGroupDialog";
import { setGroupMuted } from "../groups/groupNotifications";
import { festiveTime } from "./RestNotice";

/**
 * Lo que puede hacer quien es parte de "Nadie brinda solo" mientras descansa: silenciarlo o irse. Va en la pantalla de
 * descanso porque ahí no hay chat ni menú, y el grupo no aparece en Mis grupos hasta que vuelve.
 */
export function RestActions({ group, onMutedChange, onLeft }: {
  group: GroupInfo;
  onMutedChange: (muted: boolean) => void;
  onLeft: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const back = group.resting?.back;

  async function toggleNotifications() {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      onMutedChange((await setGroupMuted(group.id, !group.muted)).muted);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="preview__request">
      <button type="button" className="btn btn--small" aria-disabled={saving} onClick={toggleNotifications}>
        {group.muted ? "Reactivar notificaciones" : "Silenciar notificaciones"}
      </button>
      {failed && <p className="error" role="alert">No se pudieron cambiar los avisos. Probá de nuevo.</p>}
      <button type="button" className="btn btn--small btn--ghost btn--dangertext" onClick={() => setLeaving(true)}>
        Salir del grupo
      </button>
      {leaving && (
        <LeaveGroupDialog
          name={group.name}
          owner={group.role === "owner"}
          comeback={back ? `Vuelve el ${festiveTime(back)}: hasta entonces no vas a poder entrar de nuevo.` : "El grupo terminó: no vas a poder entrar de nuevo."}
          onClose={() => setLeaving(false)}
          onConfirm={async () => {
            await api(`/groups/${group.id}/leave`, { method: "POST" });
            onLeft();
          }}
        />
      )}
    </div>
  );
}
