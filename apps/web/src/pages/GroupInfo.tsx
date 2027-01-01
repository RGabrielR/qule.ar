import { GroupTagList } from "../features/groups/GroupTags";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import { UserName } from "../components/UserName";
import { api, getSocket, ROLE_LABEL, type GroupInfo as Info, type Member, type MemberPage } from "../api";
import { useMe } from "../App";
import { InvitePeopleSheet } from "../components/Invite";
import { Avatar } from "../components/Avatar";
import { BackIcon } from "../components/Icons";
import { GeneralPace } from "../features/groups/GeneralPace";
import { GroupActionMenu } from "../features/groups/GroupActionMenu";
import { setGroupMuted } from "../features/groups/groupNotifications";
import { ReportDialog } from "../components/ReportDialog";
import { slowModeText } from "../features/groups/groupRules";
import { comebackText } from "../features/groups/openGroup";
import { useTabData } from "../features/navigation/tabData";
import { markBack, usePageTransition, useReturning } from "../features/navigation/pageTransition";
import { loadedCount, savedQuery, useReturnScroll } from "../features/navigation/viewMemory";
import { GroupAvatar } from "../components/GroupAvatar";
import { isNewYear, useNochebuenaGroup } from "../features/awareness/christmas";
import { Skeleton, SkeletonRows, SkeletonText, SkeletonWait } from "../components/Skeleton";
import { useInstalledAndroidBack } from "../useSectionBack";
import { useExplicitBlur } from "../features/explicit/useExplicitBlur";
import { AiChip } from "../features/photos/AiChip";

/** Con menos integrantes se ven todos de una y no hace falta buscar. */
const SEARCH_FROM = 10;

export function GroupInfo() {
  const { id = "" } = useParams();
  const { me } = useMe();
  const blurOf = useExplicitBlur();
  const nochebuenaGroup = useNochebuenaGroup();
  const { refreshGroups, markGroupMuted } = useTabData();
  const nav = useNavigate();
  const location = useLocation();
  const enter = usePageTransition();
  const [info, setInfo] = useState<Info | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  // Los miembros llegan después que la info: mientras tanto, su esqueleto
  const [membersReady, setMembersReady] = useState(false);
  // Las recargas por socket llaman a load() sin cantidad: el ref conserva lo que se ve.
  // Al volver del perfil de alguien, sigue la búsqueda y se cargan tantos integrantes como había, para quedar en el
  // mismo lugar.
  const returning = useReturning();
  const pageRef = useRef<HTMLDivElement>(null);
  const membersKey = `integrantes:${id}`;
  const visibleMembers = useRef(returning ? loadedCount.get(membersKey) : 0);
  const [memberNext, setMemberNext] = useState<number | null>(null);
  const [query, setQuery] = useState(returning ? savedQuery.get(membersKey) : "");
  // Lo que se está buscando: va en un ref para que las recargas por socket y las acciones sigan sobre la búsqueda
  const search = useRef(query);
  const memberRequest = useRef(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [memberMenu, setMemberMenu] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [inviting, setInviting] = useState(false);

  const isMod = info?.role === "owner" || info?.role === "moderator";
  const isOwner = info?.role === "owner";

  const memberPage = useCallback((offset: number) => {
    const params = new URLSearchParams();
    if (search.current) params.set("q", search.current);
    if (offset) params.set("offset", String(offset));
    return api<MemberPage>(`/groups/${id}/members${params.size ? `?${params}` : ""}`);
  }, [id]);

  const loadMembers = useCallback(async (keepMembers: number) => {
    const request = ++memberRequest.current;
    // De a 25; si hace falta (por ejemplo al expulsar a alguien), se vuelven a pedir las páginas ya abiertas.
    const first = await memberPage(0);
    let list = first.members;
    let next = first.nextOffset;
    while (next != null && list.length < keepMembers && request === memberRequest.current) {
      const more = await memberPage(next);
      list = [...list, ...more.members];
      next = more.nextOffset;
    }
    if (request !== memberRequest.current) return;
    visibleMembers.current = list.length;
    loadedCount.set(membersKey, list.length);
    savedQuery.set(membersKey, search.current);
    setMembers(list);
    setMembersReady(true);
    setMemberNext(next);
  }, [memberPage, membersKey]);

  const load = useCallback(async (keepMembers = visibleMembers.current) => {
    try {
      const g = await api<Info>(`/groups/${id}`);
      setInfo(g);
      if (!g.role) return nav(`/grupos/${id}`, { replace: true });
      await loadMembers(keepMembers);
    } catch (e) {
      // Si falla una búsqueda, el grupo sigue estando
      if (search.current) setError((e as Error).message);
      else nav("/grupos", { replace: true });
    }
  }, [id, loadMembers, nav]);

  useEffect(() => {
    const next = query.trim();
    if (next === search.current) return;
    const timer = setTimeout(() => {
      search.current = next;
      visibleMembers.current = 0;
      setError("");
      setMemberMenu(null);
      loadMembers(0).catch((e: Error) => setError(e.message));
    }, 300);
    return () => clearTimeout(timer);
  }, [query, loadMembers]);

  useEffect(() => {
    load();
    const s = getSocket();
    const onAny = (p: { groupId: string }) => p.groupId === id && load();
    const gone = (p: { groupId: string }) => p.groupId === id && nav("/grupos", { replace: true });
    s.on("group:request", onAny);
    s.on("group:role", onAny);
    s.on("group:removed", gone);
    s.on("group:gone", gone);
    return () => {
      s.off("group:request", onAny);
      s.off("group:role", onAny);
      s.off("group:removed", gone);
      s.off("group:gone", gone);
    };
  }, [id, load, nav]);

  async function act(fn: () => Promise<unknown>) {
    setError("");
    setMemberMenu(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function loadMoreMembers() {
    if (memberNext == null || loadingMore) return;
    setError("");
    setLoadingMore(true);
    const request = memberRequest.current;
    try {
      const page = await memberPage(memberNext);
      if (request !== memberRequest.current) return;
      setMembers((prev) => {
        const nextList = [...prev, ...page.members];
        visibleMembers.current = nextList.length;
        loadedCount.set(membersKey, nextList.length);
        return nextList;
      });
      setMemberNext(page.nextOffset);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }

  function goBack() {
    markBack();
    // Volvé al origen. Si Detalles se abrió directo, volvé al chat.
    if (location.key === "default" || window.history.state?.idx === 0) nav(`/grupos/${id}`, { replace: true });
    else nav(-1);
  }

  useInstalledAndroidBack(Boolean(location.state?.fromDirectInvitations && !reporting), goBack);

  useReturnScroll(pageRef, info != null);

  if (location.hash === "#solicitudes") return <Navigate to={`/grupos/${id}/solicitudes`} replace />;
  if (!info) return <div className="page"><GroupInfoSkeleton /></div>;
  const showChatLink = Boolean(info.role && !location.state?.fromGroupChat);
  const canManageGroup = isMod && !info.isGeneral;
  const hasPendingRequests = canManageGroup && info.pendingCount > 0;

  return (
    <div className="page" ref={pageRef}>
      <header className="topbar topbar--thread">
        <button className="iconbtn" onClick={goBack} aria-label="Volver"><BackIcon /></button>
        <h1 className="topbar__grow topbar__title topbar__title--sm">{info.isGeneral ? "# " : ""}<UserName name={info.name} /></h1>
        {(canManageGroup || showChatLink) && (
          <GroupActionMenu hasPendingRequests={hasPendingRequests}>
            {(close) => (
              <>
                {canManageGroup && (
                  <Link className="group-actions__requests" to={`/grupos/${id}/solicitudes`} state={{ groupRequestsFrom: "details" }} onClick={close}>
                    Solicitudes
                    {hasPendingRequests && <span className="badge">{info.pendingCount}</span>}
                  </Link>
                )}
                {canManageGroup && isOwner && (
                  <Link to={`/grupos/${id}/editar`} state={{ fromGroupDetails: true }} onClick={close}>Editar grupo</Link>
                )}
                {canManageGroup && (
                  <Link to={`/grupos/${id}/invitaciones`} state={{ fromGroupDetails: true }} onClick={close}>Invitaciones</Link>
                )}
                {showChatLink && (
                  <Link to={`/grupos/${id}`} aria-label="Ver chat del grupo" onClick={close}>Ver chat</Link>
                )}
              </>
            )}
          </GroupActionMenu>
        )}
      </header>

      <div className={`page__body ${enter}`}>
      <section className="section group-head">
        <GroupAvatar name={info.name} photo={info.photo} explicit={info.photoExplicit} general={info.isGeneral} size="big" hat={isNewYear() && info.id === nochebuenaGroup} />
        {info.photo && <AiChip origin={info.photoAi} className="ai-chip--inline" />}
      </section>

      <section className="section">
        <h2 className="section__title">Sobre el grupo</h2>
        {info.description && <p className="profile__about group-description">{info.description}</p>}
        <GroupTagList tags={info.tags} />
        <p className="muted small hint">
          {info.memberCount} {info.memberCount === 1 ? "miembro" : "miembros"} · Tu rol: {ROLE_LABEL[info.role!]}
        </p>
        {info.openToAll && <p className="muted small">Grupo abierto: cualquiera entra sin esperar aprobación.</p>}
        <p className="muted small">{slowModeText(info.rules)}</p>
      </section>

      {info.isGeneral && me?.user.access.includes("owner") && (
        <GeneralPace rules={info.rules} onChange={(rules) => setInfo((current) => current && { ...current, rules })} />
      )}

      {error && <div className="notice notice--error" role="alert">{error}</div>}

      {!info.isGeneral && (
        <section className="section">
          <div className="section__head">
            <h2 className="section__title">Miembros <span className="muted">{info.memberCount}</span></h2>
            {canManageGroup && <button type="button" className="btn btn--small" onClick={() => setInviting(true)}>Invitar gente</button>}
          </div>
          {info.memberCount > SEARCH_FROM && (
            <div className="form members-search">
              <input className="input" type="search" placeholder="Buscar por nombre" aria-label="Buscar miembros por nombre"
                value={query} maxLength={60} onChange={(e) => setQuery(e.target.value)} />
            </div>
          )}
          {!membersReady ? <SkeletonRows flush count={Math.min(Math.max(info.memberCount, 1), 6)} avatar={40} lines={1} /> : members.length === 0 && memberNext == null ? (
            <p className="muted" role="status">Nadie con ese nombre.</p>
          ) : (
          <ul className="members">
            {members.map((m) => {
              const isMe = m.id === me?.user.id;
              const canKick = !isMe && (isOwner || (info.role === "moderator" && m.role === "member"));
              const canPromote = isOwner && !isMe;
              return (
                <li key={m.id} className="member">
                  <Link to={`/perfil/${m.id}`} className="member__who">
                    <Avatar src={m.photo} name={m.name} size={40} appear blur={blurOf(m)} />
                    <span>
                      <b><UserName name={m.name} /></b>{isMe && <span className="muted"> (vos)</span>}
                      {m.role !== "member" && <span className="pill pill--role">{ROLE_LABEL[m.role]}</span>}
                    </span>
                  </Link>
                  {(canKick || canPromote) && m.role !== "owner" && (
                    <div className="member__actions">
                      <button className="linkbtn small" onClick={() => setMemberMenu(memberMenu === m.id ? null : m.id)} aria-expanded={memberMenu === m.id}>Opciones</button>
                      {memberMenu === m.id && (
                        <div className="menu" role="menu">
                          {canPromote && m.role === "member" && (
                            <button role="menuitem" onClick={() => act(() => api(`/groups/${id}/members/${m.id}`, { method: "PATCH", json: { role: "moderator" } }))}>Hacer moderador</button>
                          )}
                          {canPromote && m.role === "moderator" && (
                            <button role="menuitem" onClick={() => act(() => api(`/groups/${id}/members/${m.id}`, { method: "PATCH", json: { role: "member" } }))}>Quitar moderador</button>
                          )}
                          {canKick && (
                            <button role="menuitem" className="danger" onClick={() => act(() => api(`/groups/${id}/members/${m.id}`, { method: "DELETE" }))}>Expulsar del grupo</button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          )}
          {memberNext != null && (
            <div className="center">
              <button className="btn btn--small" disabled={loadingMore} onClick={loadMoreMembers}>
                {loadingMore ? "Cargando…" : "Ver más"}
              </button>
            </div>
          )}
        </section>
      )}

      <section className="section">
        <div className="setting">
          <div>
            <h2 className="section__title section__title--tight">Avisos de este grupo</h2>
            <p className="muted small">
              {info.muted
                ? "Silenciado: solo te avisamos si alguien te responde."
                : "Te avisamos cuando hay mensajes nuevos (como mucho cada 10 minutos) y cuando te responden."}
            </p>
          </div>
          <button
            className={`switch ${!info.muted ? "switch--on" : ""}`}
            role="switch"
            aria-checked={!info.muted}
            aria-label="Avisos de este grupo"
            onClick={async () => {
              const muted = !info.muted;
              setInfo({ ...info, muted });
              // También en Mis grupos, así el número de la barra de abajo se entera en el momento
              markGroupMuted(id, muted);
              await setGroupMuted(id, muted).catch(() => {
                setInfo({ ...info });
                markGroupMuted(id, info.muted);
              });
            }}
          >
            <span />
          </button>
        </div>
      </section>

      {!info.isGeneral && (
        <section className="section">
          <div className="stack">
            {confirmLeave ? (
              <div className="confirm">
                <p>¿Salir de <UserName name={info.name} />? {comebackText(info)}{isOwner && " Como sos el dueño, el grupo pasa a un moderador o al miembro más antiguo. Si no queda nadie, se cierra."}</p>
                <div className="row">
                  <button className="btn" onClick={() => setConfirmLeave(false)}>Cancelar</button>
                  <button className="btn btn--danger" onClick={() => act(async () => {
                    await api(`/groups/${id}/leave`, { method: "POST" });
                    refreshGroups("clear");
                    nav("/grupos");
                  })}>Salir</button>
                </div>
              </div>
            ) : (
              <>
                <button className="btn" onClick={() => setConfirmLeave(true)}>Salir del grupo</button>
                <button type="button" className="btn btn--ghost btn--dangertext" onClick={() => setReporting(true)}>Reportar este grupo</button>
              </>
            )}
          </div>
        </section>
      )}

      {inviting && <InvitePeopleSheet groupId={id} groupName={info.name} onClose={() => setInviting(false)} onChange={() => void load()} />}
      {reporting && <ReportDialog groupId={id} name={info.name} onClose={() => setReporting(false)} />}

      {info.isGeneral && (
        <section className="section">
          <p className="muted">Este es el chat de toda la app: todo el mundo está acá y no se puede salir. Si alguien molesta, bloquealo o reportalo desde su perfil.</p>
        </section>
      )}
      </div>
    </div>
  );
}

/** Mientras llega la info del grupo: la barra, la foto y las primeras secciones con su forma. */
function GroupInfoSkeleton() {
  return (
    <SkeletonWait>
      <header className="topbar topbar--thread">
        <span className="skeleton--iconbtn" />
        <Skeleton className="skeleton--title" />
      </header>
      <section className="section group-head"><Skeleton className="skeleton--group-photo" /></section>
      <section className="section">
        <Skeleton className="skeleton--title section__title" />
        <SkeletonText lines={3} />
      </section>
      <section className="section"><SkeletonText lines={2} /></section>
    </SkeletonWait>
  );
}
