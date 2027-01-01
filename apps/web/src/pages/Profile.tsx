import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { api, type Media, type PublicProfile } from "../api";
import { UserName } from "../components/UserName";
import { isLoadFailure, LoadError, useRetryOnReconnect } from "../components/LoadError";
import { ParaYaContent } from "../features/paraYa/ParaYaContent";
import { isActive, minutesLeft } from "../features/paraYa/ParaYaMark";
import { BackIcon, FlameIcon, LockIcon, StarIcon } from "../components/Icons";
import { useMe } from "../App";
import { useTabData } from "../features/navigation/tabData";
import { GroupAvatar } from "../components/GroupAvatar";
import { InviteToGroups } from "../components/Invite";
import { ReportDialog } from "../components/ReportDialog";
import { ExplicitFlagDialog } from "../features/explicit/ExplicitFlagDialog";
import { FavoriteNote } from "../features/favorites/FavoriteNote";
import { ConversationActionDialog } from "../features/messages/ConversationActionDialog";
import { StaffDialog } from "../components/StaffDialog";
import { albumCount, AlbumGrid, AlbumViewer, untilLabel } from "../components/AlbumViewer";
import { ProfileCover, ProfileStats } from "../components/ProfileContent";
import { ReactionIcon } from "../components/Reactions";
import { reactionLabel, TOQUE_SRC } from "../reactions";
import { ProfileSwitcher } from "../features/profileSwipe/ProfileSwitcher";
import { useProfileSwipe } from "../features/profileSwipe/useProfileSwipe";
import { ShareAlbums } from "../features/photos/ShareAlbums";
import { usePageTransition } from "../features/navigation/pageTransition";
import { useReturnScroll } from "../features/navigation/viewMemory";
import { stepsToLeave } from "../features/navigation/useBackCloses";
import { useSectionBack } from "../useSectionBack";
import { ToquePicker } from "../features/profile/ToquePicker";
import { OwnedGroups } from "../features/profile/OwnedGroups";
import { Skeleton, SkeletonText, SkeletonWait } from "../components/Skeleton";
import { dropFromGrid } from "./Nearby";

export function ProfilePage() {
  const { id = "" } = useParams();
  // Cada perfil arranca de cero (sin diálogos abiertos ni scroll), también al deslizar al siguiente.
  return <ProfileView key={id} id={id} />;
}

function ProfileView({ id }: { id: string }) {
  const nav = useNavigate();
  const location = useLocation();
  // Deslizar al perfil siguiente reemplaza la pantalla (REPLACE): ahí anima useProfileSwipe, no esto
  const enter = usePageTransition();
  const goBack = useSectionBack("/cerca");
  const [p, setP] = useState<PublicProfile | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [reporting, setReporting] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  // A quién se acaba de marcar como favorito (al pasar a otro perfil, ya no cuenta)
  const [favAddedFor, setFavAddedFor] = useState<string | null>(null);
  const [staffing, setStaffing] = useState(false);
  const { me } = useMe();
  // "Avisar que es explícita" (ver features/explicit): la foto por la que se está preguntando, y el aviso de que llegó a moderación
  const [flagging, setFlagging] = useState<{ photoId: string; done: (sent: boolean) => void } | null>(null);
  const [flagNotice, setFlagNotice] = useState("");
  /** Abre la confirmación; se resuelve al cerrarla, con si se mandó el aviso o no. */
  function askFlag(index: number) {
    const photoId = p?.photoIds[index];
    if (!photoId) return Promise.resolve(false);
    return new Promise<boolean>((done) => setFlagging({ photoId, done }));
  }
  function closeFlag(sent: boolean) {
    flagging?.done(sent);
    setFlagging(null);
  }
  async function sendFlag() {
    await api(`/users/${id}/photos/${flagging!.photoId}/explicit-flag`, { method: "POST" });
    setFlagNotice("Gracias por avisar. Ya te la tapamos y moderación la va a revisar.");
    closeFlag(true);
  }
  const isOwner = Boolean(me?.user.access?.includes("owner"));
  const { refreshAfterBlock, setConversationFavorite } = useTabData();
  const [params, setParams] = useSearchParams();
  const requestedAlbum = params.get("album");
  const [viewing, setViewing] = useState<{ items: Media[]; start: number; title: string; ownerName?: string; fromChat?: boolean; isPublic?: boolean } | null>(null);
  const [toquePicker, setToquePicker] = useState(false);
  const [toqueMsg, setToqueMsg] = useState("");
  const swipe = useProfileSwipe(id, viewing == null && !reporting && !staffing && !flagging);
  const swipeProps = { ref: swipe.page, ...swipe.handlers };
  useReturnScroll(swipe.page);
  const swipeClass = swipe.active ? " profile--swipe" : "";

  useEffect(() => {
    let alive = true;
    setP(null);
    setMissing(false);
    setLoadFailed(false);
    api<PublicProfile>(`/users/${id}`).then((x) => {
      if (!alive) return;
      setP(x);
      const albums = x.privateAlbum?.albums;
      const selected = requestedAlbum === "1" ? albums?.[0] : albums?.find((album) => album.id === requestedAlbum);
      if (selected) setViewing({ items: selected.items, start: 0, title: selected.name, fromChat: Boolean(location.state?.fromChat) });
    }).catch((error) => {
      if (!alive) return;
      if (isLoadFailure(error)) setLoadFailed(true);
      else setMissing(true);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, attempt]);
  const retry = () => setAttempt((n) => n + 1);
  useRetryOnReconnect(loadFailed, retry);

  function closeViewer() {
    // Si el álbum se abrió desde el chat, cerrarlo vuelve al chat
    if (viewing?.fromChat) {
      nav(-stepsToLeave());
      return;
    }
    setViewing(null);
    if (params.get("album")) setParams({}, { replace: true });
  }

  async function message() {
    const { id: convId } = await api<{ id: string }>("/conversations", { method: "POST", json: { userId: id } });
    nav(`/mensajes/${convId}`);
  }

  async function toggleFavorite() {
    if (!p) return;
    const fav = !p.favorite;
    // La pestaña y la nota se animan al marcarla, no cada vez que se abre el perfil de un favorito
    setFavAddedFor(fav ? p.id : null);
    // Sacarla de favoritos borra también su nota
    setP({ ...p, favorite: fav, favoriteNote: fav ? p.favoriteNote : null });
    try {
      await api(`/favorites/${id}`, { method: fav ? "PUT" : "DELETE" });
      // La estrellita de Mensajes: se cambia en la bandeja que ya está cargada, sin pedirla entera
      setConversationFavorite(id, fav);
    } catch {
      setP(p);
    }
  }

  /** Mandar un toque: a la otra persona le llega un aviso. Uno cada 12 horas por persona. */
  async function sendToque(kind: string) {
    if (!p) return;
    setToquePicker(false);
    try {
      const t = await api<{ kind: string; at: string }>(`/users/${id}/toques`, { method: "POST", json: { kind } });
      setP({ ...p, myToque: t });
      setToqueMsg(`Le mandaste un toque: ${reactionLabel(kind)}`);
    } catch (err) {
      setToqueMsg((err as Error).message);
    }
  }

  async function doBlock() {
    await api("/blocks", { method: "POST", json: { userId: id } });
    dropFromGrid(id);
    refreshAfterBlock();
    nav(-stepsToLeave());
  }

  if (missing || loadFailed) {
    return (
      <div className={`page${swipeClass}`} {...swipeProps}>
        <header className="topbar topbar--thread">
          <button className="iconbtn" onClick={goBack} aria-label="Volver"><BackIcon /></button>
          {swipe.active && <ProfileSwitcher swipe={swipe} className="topbar__actions" />}
        </header>
        {loadFailed
          ? <div className={`page__body ${enter}`}><LoadError title="No se pudo cargar el perfil" onRetry={retry} /></div>
          : <div className={`empty page__body ${enter}`}><p className="empty__title">Este perfil no está disponible</p></div>}
      </div>
    );
  }
  const content = p && (
    <>
      {/* El perfil siempre llega después de la espera: el contenido sube suave en vez de reemplazar al esqueleto de golpe */}
      <div className="profile__body arrive">
        {flagNotice && <p className="notice notice--info" role="status">{flagNotice}</p>}
        {!p.isMe && (
          <div className="row">
            <button className="btn btn--primary btn--grow" onClick={message}>Mandar mensaje</button>
            <button
              className={`btn btn--icon btn--labeled btn--toque ${p.myToque ? "btn--toque-sent" : ""}`}
              onClick={() => (p.myToque ? setToqueMsg(`Ya le mandaste un toque (${reactionLabel(p.myToque.kind)}). Vas a poder mandarle otro en unas horas.`) : setToquePicker(!toquePicker))}
              aria-expanded={toquePicker}
              aria-label={p.myToque ? `Ya le mandaste un toque: ${reactionLabel(p.myToque.kind)}` : "Mandar un toque"}
              title="Mandar un toque"
            >
              {p.myToque ? <ReactionIcon kind={p.myToque.kind} size={20} /> : <img src={TOQUE_SRC} alt="" width={20} height={20} />}
              <span aria-hidden>Toque</span>
            </button>
            <button
              className={`btn btn--icon btn--labeled ${p.favorite ? `btn--fav btn--fav-tab ${favAddedFor === p.id ? "btn--fav-tab-in" : ""}` : ""}`}
              onClick={toggleFavorite}
              aria-pressed={p.favorite}
              aria-label={p.favorite ? "Sacar de favoritos" : "Agregar a favoritos"}
              title="Favoritos (privado: no se entera)"
            >
              <StarIcon filled={p.favorite} />
              <span aria-hidden>Favorito</span>
            </button>
          </div>
        )}
        {/* Pegada a la estrella: la nota es parte de tenerla en favoritos */}
        {!p.isMe && p.favorite && (
          <FavoriteNote userId={p.id} note={p.favoriteNote} appear={favAddedFor === p.id} onSaved={(favoriteNote) => setP({ ...p, favoriteNote })} />
        )}
        <ToquePicker open={toquePicker} onPick={sendToque} />
        {toqueMsg && <p className="muted small toque-msg" role="status">{toqueMsg}</p>}

        {isActive(p.paraYa) && (
          <section className="paraya paraya--mine" aria-label="Para ya">
            <div className="paraya__head">
              <span className="paraya__icon"><FlameIcon /></span>
              <div className="paraya__who"><b>{p.isMe ? "Estás para ya" : "Está para ya"}</b><span className="muted small">Por {minutesLeft(p.paraYa)} min más</span></div>
            </div>
            <ParaYaContent value={p.paraYa} name={p.displayName} mine={p.isMe} onOpen={(start) => p.paraYa && setViewing({ items: p.paraYa.photos, start, title: "Para ya", ownerName: p.isMe ? undefined : p.displayName })} />
          </section>
        )}

        {p.privateAlbum && (p.privateAlbum.albums.length ? p.privateAlbum.albums.map((a) => (
          <section className="album" key={a.id}>
            <h3 className="album__title">
              <LockIcon /> {a.name} · {albumCount(a.count, a.videos)}
            </h3>
            {!p.isMe && <p className="muted small album__until">Lo podés ver {untilLabel(a.expiresAt)}. Las fotos llevan tu nombre encima: no las compartas.</p>}
            <AlbumGrid items={a.items} watermark={!p.isMe} onOpen={(start) => setViewing({ items: a.items, start, title: a.name, ownerName: p.isMe ? undefined : p.displayName })} />
          </section>
        )) : (
          <section className="album">
            <h3 className="album__title">
              <LockIcon /> Álbum privado · {albumCount(p.privateAlbum.count, p.privateAlbum.videos)}
            </h3>
            <p className="muted small"><UserName name={p.displayName} /> todavía no te compartió ningún álbum.</p>
          </section>
        ))}

        <ProfileStats p={p} />
        {Boolean(p.commonGroups?.length) && (
          <section aria-labelledby="common-groups">
            <h2 id="common-groups" className="section__title">{p.commonGroups!.length === 1 ? "Un grupo en común" : "Grupos en común"}</h2>
            <ul className="common-groups">
              {p.commonGroups!.map((g) => (
                <li key={g.id}>
                  <Link to={`/grupos/${g.id}`} className="common-groups__item">
                    <GroupAvatar name={g.name} photo={g.photo} explicit={g.photoExplicit} size="sm" />
                    <UserName name={g.name} className="common-groups__name" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <OwnedGroups groups={p.groups ?? []} mine={p.isMe} />

        {!p.isMe && me && (
          <ShareAlbums
            userId={p.id}
            name={p.displayName}
            me={me}
            shares={p.myShares}
            onChange={(myShares) => setP({ ...p, myShares, iSharedAlbum: myShares.length > 0 })}
          />
        )}
        {!p.isMe && <InviteToGroups userId={p.id} name={p.displayName} />}

        {!p.isMe && (
          <div className="profile__safety">
            <div className="row">
              <button className="btn btn--ghost" onClick={() => setConfirmBlock(true)}>Bloquear</button>
              <button className="btn btn--ghost" onClick={() => setReporting(true)}>Reportar</button>
              {isOwner && <button className="btn btn--ghost" onClick={() => setStaffing(true)}>Moderación</button>}
            </div>
          </div>
        )}
      </div>
      {viewing && <AlbumViewer items={viewing.items} start={viewing.start} title={viewing.title} ownerName={viewing.ownerName} onClose={closeViewer} watermark={!p.isMe && !viewing.isPublic} />}
      {reporting && <ReportDialog userId={p.id} name={p.displayName} onClose={() => setReporting(false)} />}
      {/* La misma hoja de abajo que al bloquear desde Mensajes */}
      {confirmBlock && <ConversationActionDialog action="block" name={p.displayName} onConfirm={doBlock} onClose={() => setConfirmBlock(false)} />}
      {flagging && <ExplicitFlagDialog name={p.displayName} onConfirm={sendFlag} onClose={() => closeFlag(false)} />}
      {staffing && <StaffDialog userId={p.id} name={p.displayName} onClose={() => setStaffing(false)} />}
    </>
  );

  return (
    <div className={`page profile${swipeClass}`} {...swipeProps}>
      {/* Borde de arriba fijo, para que iOS 26 no desenfoque la parte de arriba de la foto (ver .profile__edge) */}
      <div className="profile__edge" aria-hidden="true" />
      <div className={`page__body ${enter}`}>
      <ProfileCover
        photos={p?.photos}
        photosBlur={p?.photosBlur}
        photosAi={p?.photosAi}
        coverPhoto={swipe.current?.coverPhoto}
        coverBlur={swipe.current?.blur}
        coverAi={swipe.current?.photoAi}
        displayName={p?.displayName}
        age={p?.age}
        status={p ?? undefined}
        back={<button className="iconbtn iconbtn--float" onClick={goBack} aria-label="Volver"><BackIcon /></button>}
        aside={swipe.active && <ProfileSwitcher swipe={swipe} className="profile-switch--cover" />}
        onOpen={(items, start) => setViewing({ items, start, title: "Fotos de perfil", isPublic: true })}
        onFlag={p && !p.isMe && me?.profile?.hideExplicit ? askFlag : undefined}
      />
      {content ?? <ProfileSkeleton />}
      </div>
    </div>
  );
}

/** Mientras llega el perfil: los botones de arriba, el texto y la tabla de datos, con su forma. */
function ProfileSkeleton() {
  return (
    <SkeletonWait className="profile__body">
      <div className="row">
        <Skeleton className="skeleton--btn skeleton--grow" />
        <Skeleton className="skeleton--btn skeleton--icon" />
        <Skeleton className="skeleton--btn skeleton--icon" />
      </div>
      <SkeletonText lines={2} />
      <Skeleton className="skeleton--stats" />
    </SkeletonWait>
  );
}
