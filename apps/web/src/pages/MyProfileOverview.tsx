import { seesDevs } from "../staff";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { isImpossibleAge } from "@mortero/shared/age";
import type { Media } from "../api";
import { useMe } from "../App";
import { useScreenTiming } from "../features/metrics/screenTiming";
import { albumCount, AlbumViewer } from "../components/AlbumViewer";
import { EditIcon, EyeIcon, LockIcon, SettingsIcon, StarIcon } from "../components/Icons";
import { ProfileCover, ProfileStats } from "../components/ProfileContent";
import { VerifyEmailBanner } from "../features/auth/VerifyEmailBanner";
import { useTabTransition } from "../features/navigation/pageTransition";
import { ShareProfile } from "../features/share/ShareProfile";
import { useRememberScroll } from "../features/navigation/viewMemory";

export function MyProfileOverview() {
  const { me } = useMe();
  useScreenTiming("yo", me !== null);
  const [viewingAlbum, setViewingAlbum] = useState<string | null>(null);
  const [viewingPhotos, setViewingPhotos] = useState<{ items: Media[]; start: number } | null>(null);
  const enter = useTabTransition();
  const pageRef = useRef<HTMLDivElement>(null);
  useRememberScroll(pageRef, Boolean(me?.profile));

  if (!me?.profile) return null;
  const { profile, photos } = me;
  const publicPhotos = photos.filter((photo) => !photo.isPrivate).map((photo) => photo.url);
  const publicPhotosAi = photos.filter((photo) => !photo.isPrivate).map((photo) => photo.ai);
  // Cada álbum privado con lo que tiene adentro (los vacíos no se muestran acá)
  const albums = me.albums.flatMap((a) => {
    const items = photos.filter((photo) => photo.isPrivate && photo.albumId === a.id);
    return items.length ? [{ ...a, items, videos: items.filter((photo) => photo.kind === "video").length }] : [];
  });
  const viewing = albums.find((a) => a.id === viewingAlbum);

  return (
    <div className="page profile" ref={pageRef}>
      <header className="topbar">
        <p className="topbar__title">Mi perfil</p>
        <Link to="/yo/configuracion" className="iconbtn" aria-label="Configuración" title="Configuración">
          <SettingsIcon />
        </Link>
      </header>

      <div className={`page__body ${enter}`}>
      <ProfileCover photos={publicPhotos} photosAi={publicPhotosAi} displayName={profile.displayName} age={profile.showAge ? profile.age : null}
        onOpen={(items, start) => setViewingPhotos({ items, start })} />

      <div className="profile__body">
        <Link to="/yo/editar" className="btn btn--primary"><EditIcon /> Editar perfil</Link>
        <ShareProfile userId={me.user.id} />
        <VerifyEmailBanner />
        {isImpossibleAge(profile.age) && (
          <p className="notice notice--info"><span>Tu edad está mal: el año de nacimiento no puede ser. <Link to="/yo/editar">Corregila acá</Link>.</span></p>
        )}

        <section aria-labelledby="my-profile-activity">
          <h2 id="my-profile-activity" className="section__title">Tu actividad</h2>
          <nav className="quicklinks" aria-label="Tu actividad">
            <Link to="/visitas" className="quicklink"><EyeIcon /> Quién me vio</Link>
            <Link to="/favoritos" className="quicklink"><StarIcon size={18} /> Favoritos</Link>
            <Link to="/yo/sugerencias" className="quicklink quicklink--wide">Sugerencias y errores</Link>
            {me.user.isAdmin && <Link to="/admin" className="quicklink quicklink--wide">Moderación</Link>}
            {me.user.access.includes("metrics") && <Link to="/yo/numeros" className="quicklink quicklink--wide">Números de la app</Link>}
            {seesDevs(me.user.access) && <Link to="/devs" className="quicklink quicklink--wide">Para devs</Link>}
          </nav>
        </section>

        <section aria-labelledby="my-profile-details">
          <h2 id="my-profile-details" className="section__title">Sobre vos</h2>
          <div className="stack">
            <ProfileStats p={profile} empty={<p className="muted">Agregá los datos que quieras mostrar desde Editar perfil.</p>} />
          </div>
        </section>

        {albums.length ? albums.map((a) => (
          <section className="album my-profile__album" key={a.id}>
            <div>
              <h2 className="album__title"><LockIcon /> {a.name}</h2>
              <p className="muted small">{albumCount(a.items.length, a.videos)}</p>
            </div>
            <button type="button" className="btn btn--small" onClick={() => setViewingAlbum(a.id)} aria-label={`Ver ${a.name}`}>Ver álbum</button>
          </section>
        )) : (
          <section className="album my-profile__album">
            <div>
              <h2 className="album__title"><LockIcon /> Álbum privado</h2>
              <p className="muted small">Todavía no agregaste archivos.</p>
            </div>
          </section>
        )}
      </div>
      </div>

      {viewing && <AlbumViewer items={viewing.items} title={viewing.name} onClose={() => setViewingAlbum(null)} />}
      {viewingPhotos && <AlbumViewer {...viewingPhotos} title="Fotos de perfil" onClose={() => setViewingPhotos(null)} />}
    </div>
  );
}
