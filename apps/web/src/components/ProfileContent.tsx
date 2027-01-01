import { useNavigate } from "react-router";
import { applyQuickFilter, QUICK_FILTER_LABEL, type QuickFilterKey } from "../features/nearby/quickFilter";
import { zodiacLabel } from "../features/profile/zodiac";
import { useState, type ReactNode } from "react";
import { SocialUsernames } from "../features/profile/SocialUsernames";
import { UserName } from "./UserName";
import type { AiOrigin, Media, PublicProfile } from "../api";
import { hasPlaceLabel } from "../features/place/hasPlace";
import { ProfileCoverImage } from "../features/profile/ProfileCoverImage";
import { ExplicitFlagButton, ExplicitVeil } from "../features/explicit/ExplicitVeil";
import { usePreloadPhotos } from "../features/profile/usePreloadPhotos";
import { AiChip } from "../features/photos/AiChip";

type CoverProps = {
  photos?: string[];
  /** Para cada foto de `photos`, si está hecha con IA. */
  photosAi?: AiOrigin[];
  coverPhoto?: string | null;
  /** Cuáles de `photos` van borrosas (fotos explícitas, si eligió taparlas), y si va borrosa `coverPhoto`. */
  photosBlur?: boolean[];
  coverBlur?: boolean;
  /** Si `coverPhoto` (la de la grilla, mientras carga el perfil) está hecha con IA. */
  coverAi?: AiOrigin;
  displayName?: string;
  age?: number | null;
  status?: Pick<PublicProfile, "online" | "recent" | "distance">;
  back?: ReactNode;
  /** Algo más sobre la foto, abajo a la derecha (por ejemplo, pasar al perfil siguiente). */
  aside?: ReactNode;
  /**
   * Avisar que la foto que se ve debería estar tapada (solo a quien tiene tapadas las fotos explícitas, en perfiles
   * ajenos). Devuelve si se pudo; si sí, la foto queda tapada para quien avisó.
   */
  onFlag?: (index: number) => Promise<boolean>;
  /** Abrir las fotos enteras, a pantalla completa. Llegan solo las que se ven destapadas, y en cuál empezar. */
  onOpen?: (photos: Media[], start: number) => void;
};

export function ProfileCover({ photos, photosAi, coverPhoto, coverAi, photosBlur, coverBlur, displayName, age, status, back, aside, onFlag, onOpen }: CoverProps) {
  const [selected, setSelected] = useState(0);
  // Fotos tapadas que se destaparon con "Ver foto" (cada una por separado, hasta salir del perfil)
  const [revealed, setRevealed] = useState<ReadonlySet<number>>(new Set());
  // Fotos de las que avisó que deberían estar tapadas: se le tapan en el momento
  const [flagged, setFlagged] = useState<ReadonlySet<number>>(new Set());
  const count = photos?.length ?? 0;
  const index = Math.min(selected, count - 1);
  const source = photos ? photos[index] : coverPhoto;
  const covered = (i: number) => (Boolean(photosBlur?.[i]) || flagged.has(i)) && !revealed.has(i);
  const blurred = photos ? covered(index) : Boolean(coverBlur);
  const canFlag = Boolean(onFlag && photos && source && !photosBlur?.[index] && !flagged.has(index));
  function open() {
    // Las tapadas no se abren: pasando de foto aparecerían destapadas
    const shown = photos!.flatMap((url, i) => (covered(i) ? [] : [{ i, url }]));
    onOpen!(shown.map(({ i, url }) => ({ url, kind: "photo", thumb: null, seconds: null, ai: photosAi?.[i] ?? null })), shown.findIndex(({ i }) => i === index));
  }
  const preview = source && source === coverPhoto ? `${source}?s=cover` : undefined;
  const fallback = displayName && <div className="profile__nophoto">{displayName.charAt(0).toUpperCase()}</div>;
  // Las demás fotos se bajan por detrás cuando ya se ve la primera
  const [coverReady, setCoverReady] = useState(false);
  usePreloadPhotos(photos, index, coverReady);
  return (
    <div className="profile__photo">
      {source || !photos ? (
        <ProfileCoverImage
          key={source}
          photo={photos ? source ?? undefined : undefined}
          preview={preview}
          alt={displayName ? `Foto de ${displayName}` : ""}
          fallback={fallback}
          blur={blurred}
          onReady={() => setCoverReady(true)}
        />
      ) : (
        fallback
      )}
      {blurred && photos && <ExplicitVeil onReveal={() => setRevealed(new Set(revealed).add(index))} />}
      {canFlag && (
        <ExplicitFlagButton onFlag={async () => {
          if (await onFlag!(index)) setFlagged(new Set(flagged).add(index));
        }} />
      )}
      {back}
      {source && <AiChip origin={photos ? photosAi?.[index] : coverAi} className="ai-chip--cover" />}
      {photos && count > 1 && (
        <div className={back ? "profile__dots profile__dots--with-back" : "profile__dots"}>
          {photos.map((_, i) => (
            <button key={i} aria-label={`Foto ${i + 1}`} aria-current={i === index ? "true" : undefined} className={i === index ? "on" : ""} onClick={() => setSelected(i)} />
          ))}
        </div>
      )}
      {onOpen && photos && source && !blurred && (
        <button className={`profile__tap profile__tap--open${count > 1 ? "" : " profile__tap--whole"}`} aria-label="Ver la foto entera" onClick={open} />
      )}
      {count > 1 && (
        <>
          <button className="profile__tap profile__tap--prev" aria-label="Foto anterior" onClick={() => setSelected((index - 1 + count) % count)} />
          <button className="profile__tap profile__tap--next" aria-label="Foto siguiente" onClick={() => setSelected((index + 1) % count)} />
        </>
      )}
      {aside}
      {displayName && <div className={aside ? "profile__name profile__name--with-aside" : "profile__name"}>
        <div className="profile__nameline">
          <h1><UserName name={displayName} /></h1>
          {age != null && <span>{age}</span>}
        </div>
        {(status && (status.online || status.recent || status.distance)) && (
          <p className="profile__status">
            {status.online ? <><i className="dot dot--on" /> En línea</> : status.recent ? <><i className="dot dot--recent" /> Hace un rato</> : null}
            {(status.online || status.recent) && status.distance && " · "}
            {status.distance}
          </p>
        )}
      </div>}
    </div>
  );
}

type StatsInput = Pick<PublicProfile, "instagramUsername" | "xUsername" | "about" | "heightCm" | "weightKg" | "bodyType" | "position" | "relationship" | "pronouns" | "hasPlace" | "zodiacSign" | "hivStatus" | "lastTested" | "tribes" | "lookingFor" | "kinks">;

function FilterBadges({ filterKey, values }: { filterKey: QuickFilterKey; values: string[] }) {
  const navigate = useNavigate();
  function openNearby(value: string) {
    applyQuickFilter(filterKey, value);
    navigate("/cerca");
  }

  return (
    <div className="chips">
      {values.map((value) => (
        <button key={value} type="button" className="chip chip--link" aria-label={QUICK_FILTER_LABEL[filterKey](value)} onClick={() => openNearby(value)}>
          {value}
        </button>
      ))}
    </div>
  );
}

export function ProfileStats({ p, empty = null }: { p: StatsInput; empty?: ReactNode }) {
  const rows: [string, string | null][] = [
    ["Altura", p.heightCm ? `${p.heightCm} cm` : null],
    ["Peso", p.weightKg ? `${p.weightKg} kg` : null],
    ["Contextura", p.bodyType],
    ["Rol", p.position],
    ["Relación", p.relationship],
    ["Pronombres", p.pronouns],
    ["Lugar", hasPlaceLabel(p.hasPlace)],
    ["Signo", p.zodiacSign ? zodiacLabel(p.zodiacSign) : null],
    ["Estado serológico", p.hivStatus],
    ["Último test", p.lastTested ? new Date(p.lastTested + "T12:00").toLocaleDateString("es-AR", { month: "long", year: "numeric" }) : null],
  ];
  const visible = rows.filter(([, v]) => v);
  const hasSocial = Boolean(p.instagramUsername || p.xUsername);
  if (!p.about && !hasSocial && !visible.length && !p.tribes.length && !p.lookingFor.length && !p.kinks.length) return empty;
  return (
    <>
      {p.about && <p className="profile__about">{p.about}</p>}
      {hasSocial && <SocialUsernames values={p} />}
      {visible.length > 0 && (
        <dl className="stats">
          {visible.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      )}
      {p.tribes.length > 0 && (
        <section className="profile__section">
          <h3>Tribus</h3>
          <FilterBadges filterKey="tribes" values={p.tribes} />
        </section>
      )}
      {p.lookingFor.length > 0 && (
        <section className="profile__section">
          <h3>Busca</h3>
          <FilterBadges filterKey="lookingFor" values={p.lookingFor} />
        </section>
      )}
      {p.kinks.length > 0 && (
        <section className="profile__section">
          <h3>Morbos</h3>
          <FilterBadges filterKey="kinks" values={p.kinks} />
        </section>
      )}
    </>
  );
}
