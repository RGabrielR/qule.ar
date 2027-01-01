import { groupTagsFromQuery } from "@mortero/shared/groupTags";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { loadedCount, useRememberScroll } from "../features/navigation/viewMemory";
import { api, getSocket, ROLE_LABEL, upload, type GroupListing, type MyGroup } from "../api";
import { GroupAvatar } from "../components/GroupAvatar";
import { isNewYear, useNochebuenaGroup } from "../features/awareness/christmas";
import { PhotoPicker, type PreparedGroupPhoto } from "../components/GroupPhoto";
import { GROUP_EVENTS, useTabData } from "../features/navigation/tabData";
import { usePullToRefresh } from "../features/navigation/pullToRefresh";
import { AtIcon, BellOffIcon, HashIcon, PlusIcon } from "../components/Icons";
import { JoinButton } from "../components/JoinButton";
import { PendingTab, pendingTotal } from "../features/groups/PendingTab";
import { GroupTagEditor, GroupTagFilter, GroupTagList } from "../features/groups/GroupTags";
import { OpenGroupSetting } from "../features/groups/OpenGroupSetting";
import { comebackText } from "../features/groups/openGroup";
import { ago } from "../ago";
import { useScreenTiming } from "../features/metrics/screenTiming";
import { DialogFocus } from "../components/DialogFocus";
import { useTabTransition } from "../features/navigation/pageTransition";
import { SkeletonRows } from "../components/Skeleton";
import { useArrival } from "../components/useArrival";
import { GroupRow } from "../features/groups/GroupRow";
import { GroupSelectionBar } from "../features/groups/GroupSelectionBar";
import { inBatches } from "../inBatches";
import { LeaveGroupDialog } from "../features/groups/LeaveGroupDialog";
import { setGroupMuted } from "../features/groups/groupNotifications";
import { useMessageMenuPosition } from "../useMessageMenuPosition";
import { backdropClick } from "../components/backdropClick";

/** Tiene que coincidir con EXPLORE_PAGE en apps/api/src/routes/groups.ts */
const GROUPS_PAGE = 60;
type GroupPage = { groups: GroupListing[]; nextOffset: number | null };

export function Groups() {
  const [params, setParams] = useSearchParams();
  const ver = params.get("ver");
  const tab = ver === "todos" ? "all" : "mine";
  // Dentro de Mis grupos: los grupos (como los chats, el del mensaje más nuevo arriba) o lo que espera respuesta
  const mineView = ver === "solicitudes" ? "pending" : "groups";
  const { groups: mine, invites, refreshGroups, markGroupMuted } = useTabData();
  const nochebuenaGroup = useNochebuenaGroup();
  const hatted = isNewYear() ? nochebuenaGroup : null;
  useScreenTiming("grupos", mine !== null);
  const pending = pendingTotal(mine, invites);
  const [all, setAll] = useState<GroupListing[] | null>(null);
  const [resultKey, setResultKey] = useState<string | null>(null);
  const [tagFilterOpen, setTagFilterOpen] = useState(false);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // La búsqueda y las etiquetas van en la dirección para recuperarlas al volver de un grupo.
  const q = params.get("q") ?? "";
  const tags = groupTagsFromQuery(params.get("tags"));
  const tagQuery = tags.join(",");
  const query = new URLSearchParams({ q, ...(tagQuery && { tags: tagQuery }) }).toString();
  const searchKey = `grupos:${query}`;
  const currentKey = useRef(searchKey);
  currentKey.current = searchKey;
  const visible = resultKey === searchKey ? all : null;
  const shown = visible?.length ?? 0;

  function setSearch(text: string, selectedTags: string[]) {
    setParams({ ver: "todos", ...(text && { q: text }), ...(selectedTags.length && { tags: selectedTags.join(",") }) }, { replace: true });
  }

  const enter = useTabTransition();
  const pageRef = useRef<HTMLDivElement>(null);
  useRememberScroll(pageRef, tab === "mine" ? mine != null : visible != null);
  const [creating, setCreating] = useState(false);
  const [returning] = useState(() => loadedCount.get(searchKey) > 0);
  const arriveMine = useArrival(mine?.map((g) => g.id));
  const arriveAll = useArrival(visible?.map((g) => g.id), { quietFirst: returning });
  // El menú del clic derecho (Silenciar / Salir) en compu
  const positionMenu = useMessageMenuPosition(pageRef);
  const [leaving, setLeaving] = useState<MyGroup | null>(null);
  const [muteError, setMuteError] = useState(false);
  // Grupos seleccionados al mantener apretado uno de Mis grupos (null: no se está seleccionando), como en Mensajes
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const selecting = selected != null && tab === "mine" && mineView === "groups";
  const exitSelection = useCallback(() => setSelected(null), []);
  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    // Al sacar el último se sale de la selección
    return next.size ? next : null;
  });
  const chosen = selecting ? mine?.filter((g) => selected?.has(g.id)) ?? [] : [];

  // Al cambiar de solapa se sale de la selección
  useEffect(() => { setSelected(null); }, [tab, mineView]);

  async function setMuted(groups: MyGroup[], muted: boolean) {
    setMuteError(false);
    const changing = groups.filter((g) => g.muted !== muted);
    for (const g of changing) markGroupMuted(g.id, muted);
    try {
      await inBatches(changing, (g) => setGroupMuted(g.id, muted));
    } catch {
      for (const g of changing) markGroupMuted(g.id, !muted);
      setMuteError(true);
    }
  }

  // Al recargar por un evento o al unirse, se conserva lo que ya estaba cargado.
  const loadAll = useCallback((keep = 0) => {
    const limit = Math.max(GROUPS_PAGE, Math.min(300, keep));
    return api<GroupPage>(`/groups/all?${query}&limit=${limit}`)
      .then((r) => {
        if (currentKey.current !== searchKey) return;
        setAll(r.groups);
        setNextOffset(r.nextOffset);
        setResultKey(searchKey);
      }).catch(() => {});
  }, [query, searchKey]);

  async function loadMore() {
    if (resultKey !== searchKey || nextOffset == null || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = await api<GroupPage>(`/groups/all?${query}&offset=${nextOffset}`);
      if (currentKey.current !== searchKey) return;
      setAll((prev) => {
        const seen = new Set((prev ?? []).map((g) => g.id));
        return [...(prev ?? []), ...r.groups.filter((g) => !seen.has(g.id))];
      });
      setNextOffset(r.nextOffset);
    } catch {
      // Se puede volver a tocar
    } finally {
      setLoadingMore(false);
    }
  }

  const pullRefresh = usePullToRefresh(pageRef, () =>
    Promise.all([refreshGroups("refresh"), tab === "all" ? loadAll(shown) : undefined]),
  );

  useEffect(() => {
    if (tab !== "all") return;
    const s = getSocket();
    const refresh = () => loadAll(shown);
    for (const ev of GROUP_EVENTS) s.on(ev, refresh);
    return () => {
      for (const ev of GROUP_EVENTS) s.off(ev, refresh);
    };
  }, [loadAll, tab, shown]);

  useEffect(() => {
    if (visible) loadedCount.set(searchKey, visible.length);
  }, [visible, searchKey]);

  useEffect(() => {
    if (tab !== "all") return;
    const t = setTimeout(() => loadAll(loadedCount.get(searchKey)), 250);
    return () => clearTimeout(t);
  }, [tab, searchKey, loadAll]);

  return (
    <div className="page" ref={pageRef}>
      {selecting ? (
        <GroupSelectionBar groups={chosen} total={mine?.length ?? 0} onExit={exitSelection}
          onSelectAll={() => setSelected(new Set(mine?.map((g) => g.id)))}
          onMute={(muted) => { void setMuted(chosen, muted); exitSelection(); }}
          onLeave={(g) => { setLeaving(g); exitSelection(); }} />
      ) : (
        <header className="topbar">
          <h1 className="topbar__title">Grupos</h1>
          <button className="btn btn--small btn--primary" onClick={() => setCreating(true)}><PlusIcon /> Crear</button>
        </header>
      )}
      {pullRefresh}
      {muteError && <div className="notice notice--error" role="alert">No se pudieron cambiar los avisos del grupo. Probá de nuevo.</div>}

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "mine"} onClick={() => setParams({})}>
          Mis grupos{tab !== "mine" && pending > 0 && <span className="badge tabs__badge" aria-label={`${pending} pendientes`}>{pending > 99 ? "99+" : pending}</span>}
        </button>
        <button role="tab" aria-selected={tab === "all"} onClick={() => setParams({ ver: "todos" })}>Todos los grupos</button>
      </div>

      <div className={`page__body ${enter}`}>
      {tab === "mine" ? (
        <>
        <div className="gsubtabs" role="tablist" aria-label="Mis grupos">
          <button type="button" role="tab" className={`chip ${mineView === "groups" ? "chip--on" : ""}`} aria-selected={mineView === "groups"}
            onClick={() => setParams({}, { replace: true })}>Grupos</button>
          <button type="button" role="tab" className={`chip ${mineView === "pending" ? "chip--on" : ""}`} aria-selected={mineView === "pending"}
            onClick={() => setParams({ ver: "solicitudes" }, { replace: true })}>
            Solicitudes{pending > 0 && <span className="badge" key={pending}>{pending > 99 ? "99+" : pending}</span>}
          </button>
        </div>
        {mine == null ? <GroupsSkeleton /> : mineView === "pending" ? (
          <PendingTab groups={mine} invites={invites ?? []} onChange={() => refreshGroups("refresh")} />
        ) : (
        <ul className={`glist ${selecting ? "glist--selecting" : ""}`}>
          {mine.map((g) => {
            const { className, style } = arriveMine(g.id);
            return (
              <GroupRow key={g.id} group={g} className={className} style={style} positionMenu={positionMenu}
                selecting={selecting} selected={selecting && !!selected?.has(g.id)} onSelect={() => toggle(g.id)}
                onAction={(action) => action === "leave" ? setLeaving(g) : void setMuted([g], !g.muted)}>
                <GroupAvatar name={g.name} photo={g.photo} explicit={g.photoExplicit} general={g.isGeneral} appear hat={g.id === hatted} />
                <div className="gcard__text">
                  <div className="gcard__top">
                    <b>{g.name}</b>
                    {g.role !== "member" && <span className="pill">{ROLE_LABEL[g.role]}</span>}
                    {g.lastMessageAt && <time className="gcard__time" dateTime={g.lastMessageAt}>{ago(g.lastMessageAt)}</time>}
                  </div>
                  <p className="gcard__desc">{g.description}</p>
                  <GroupTagList tags={g.tags} />
                  <p className="gcard__meta">{g.memberCount} {g.memberCount === 1 ? "miembro" : "miembros"}</p>
                </div>
                {g.muted && <span className="gcard__muted" role="img" aria-label="Grupo silenciado"><BellOffIcon /></span>}
                {g.mentions.length > 0 && (
                  <span className="gcard__mention" role="img"
                    aria-label={g.mentions.length === 1 ? "Te mencionaron" : `Te mencionaron ${g.mentions.length} veces`}>
                    <AtIcon />
                  </span>
                )}
                {g.unread && <span className="gcard__unread" role="img" aria-label="Mensajes nuevos" />}
              </GroupRow>
            );
          })}
          {mine.length <= 1 && (
            <li className="empty empty--inline">
              <p className="muted">Por ahora solo estás en el general. Mirá <button className="linkbtn" onClick={() => setParams({ ver: "todos" })}>todos los grupos</button> o creá uno.</p>
            </li>
          )}
        </ul>
        )}
        </>
      ) : (
        <>
          <div className="searchbar group-search">
            <input className="input" type="search" placeholder="Buscar grupos…" value={q} onChange={(e) => setSearch(e.target.value, tags)} aria-label="Buscar grupos" />
            <button type="button" className={tags.length ? "btn btn--primary" : "btn"} aria-haspopup="dialog"
              aria-label={tags.length ? `Filtrar por etiquetas · ${tags.length}` : "Filtrar por etiquetas"} onClick={() => setTagFilterOpen(true)}>
              <HashIcon />{tags.length > 0 && <span>{tags.length}</span>}
            </button>
          </div>
          {tags.length > 0 && <div className="searchbar"><GroupTagList tags={tags} /></div>}
          {visible == null ? <GroupsSkeleton /> : visible.length === 0 ? (
            <div className="empty">
              <p className="empty__title">{q || tags.length ? "No encontramos grupos con esos filtros" : "Todavía no hay grupos"}</p>
              {q || tags.length
                ? <button type="button" className="btn btn--small" onClick={() => setSearch("", [])}>Ver todos los grupos</button>
                : <p className="muted">¿Por qué no creás el primero?</p>}
            </div>
          ) : (
            <ul className="glist">
              {visible.map((g) => {
                const { className, style } = arriveAll(g.id);
                return (
                <li key={g.id} className={`gcard gcard--static ${className}`} style={style}>
                  <GroupAvatar name={g.name} photo={g.photo} explicit={g.photoExplicit} appear hat={g.id === hatted} />
                  <div className="gcard__text">
                    <Link className="gcard__details" to={`/grupos/${g.id}${g.role ? "/info" : ""}`}>
                      <b>{g.name}</b>
                      {g.description && <p className="gcard__desc">{g.description}</p>}
                      <GroupTagList tags={g.tags} />
                    </Link>
                    <p className="gcard__meta">
                      {g.memberCount} {g.memberCount === 1 ? "miembro" : "miembros"}
                    </p>
                  </div>
                  <div className="gcard__action">
                    <JoinButton g={g} onChange={() => { loadAll(shown); refreshGroups("refresh"); }} />
                  </div>
                </li>
                );
              })}
              {nextOffset != null && (
                <li className="glist__more">
                  <button className="btn" disabled={loadingMore} onClick={loadMore}>{loadingMore ? "Cargando…" : "Ver más grupos"}</button>
                </li>
              )}
            </ul>
          )}
        </>
      )}
      </div>

      {tab === "all" && tagFilterOpen && (
        <GroupTagFilter initial={tags} onClose={() => setTagFilterOpen(false)} onApply={(next) => {
          setSearch(q, next);
          setTagFilterOpen(false);
        }} />
      )}
      {leaving && <LeaveGroupDialog name={leaving.name} owner={leaving.role === "owner"} comeback={comebackText(leaving)} onClose={() => setLeaving(null)}
        onConfirm={async () => {
          await api(`/groups/${leaving.id}/leave`, { method: "POST" });
          // "refresh": la lista sigue a la vista mientras llega la nueva, sin el grupo
          await refreshGroups("refresh");
        }} />}
      {creating && <CreateGroup onClose={() => setCreating(false)} />}
    </div>
  );
}

/** Mientras llegan los grupos: tarjetas con la forma de las de la lista (imagen de 48 y tres líneas). */
function GroupsSkeleton() {
  return <SkeletonRows count={7} avatar={48} square lines={3} className="glist" />;
}

function CreateGroup({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const { refreshGroups } = useTabData();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [openToAll, setOpenToAll] = useState(false);
  const [photo, setPhoto] = useState<PreparedGroupPhoto | null>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Mientras se crea no se puede cerrar: el grupo se crearía igual aunque se haya tocado Cancelar
  const close = () => { if (!busy) onClose(); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (preparingPhoto || busy) return;
    setBusy(true);
    setError("");
    try {
      const { id } = await api<{ id: string }>("/groups", { method: "POST", json: { name, description: description || null, tags, openToAll } });
      // El grupo ya está creado: si la foto falla, se puede volver a poner desde la info del grupo
      if (photo) await upload(`/groups/${id}/photo`, photo.file, photo.aiFields).catch(() => {});
      refreshGroups("refresh");
      // En compu la lista sigue montada al lado del chat: si no se cierra acá, la hoja queda abierta
      onClose();
      nav(`/grupos/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" {...backdropClick(close)}>
      <form className="sheet sheet--tall" role="dialog" aria-modal aria-labelledby="create-title" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <DialogFocus onClose={close} />
        <div className="sheet__head">
          <h2 id="create-title">Crear un grupo</h2>
        </div>
        <div className="sheet__body form">
          <PhotoPicker name={name || "?"} file={photo?.file ?? null} onPick={setPhoto} preparing={preparingPhoto} onPreparing={setPreparingPhoto} />
          <label className="field">
            <span>Nombre</span>
            <input className="input" required minLength={3} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
          <label className="field">
            <span>Descripción</span>
            <textarea className="input" rows={3} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="¿De qué va el grupo?" />
          </label>
          <GroupTagEditor tags={tags} onChange={setTags} />
          <OpenGroupSetting open={openToAll} onChange={setOpenToAll} />
          <p className="muted small">Vas a ser el dueño. Podés cambiar todo esto cuando quieras.</p>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
        <div className="row sheet__foot">
          <button type="button" className="btn" disabled={busy} onClick={close}>Cancelar</button>
          <button className="btn btn--primary" disabled={busy || preparingPhoto || name.trim().length < 3}>{busy ? "Creando…" : "Crear grupo"}</button>
        </div>
      </form>
    </div>
  );
}
