import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router";
import { api } from "../../api";
import { BackIcon } from "../../components/Icons";
import { useSectionBack } from "../../useSectionBack";

export function GroupMentionProfile() {
  const { id = "", mid = "", start = "" } = useParams();
  const path = `/groups/${encodeURIComponent(id)}/messages/${encodeURIComponent(mid)}/mentions/${encodeURIComponent(start)}`;
  return <MentionProfile key={path} path={path} groupId={id} />;
}

function MentionProfile({ path, groupId }: { path: string; groupId: string }) {
  const [profile, setProfile] = useState<{ id: string } | null>();
  const goBack = useSectionBack(`/grupos/${groupId}`);

  useEffect(() => {
    const request = new AbortController();
    api<{ id: string }>(path, { signal: request.signal }).then(setProfile).catch(() => {
      if (!request.signal.aborted) setProfile(null);
    });
    return () => request.abort();
  }, [path]);

  if (profile) return <Navigate to={`/perfil/${profile.id}`} replace />;
  return (
    <div className="page">
      <header className="topbar">
        <button className="iconbtn" onClick={goBack} aria-label="Volver"><BackIcon /></button>
      </header>
      {profile === null
        ? <div className="empty"><p className="empty__title">Este perfil no está disponible</p></div>
        : <div className="empty" role="status">Abriendo el perfil…</div>}
    </div>
  );
}
