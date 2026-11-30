import { useState, type ReactNode } from "react";
import type { PublicProfile } from "../api";
import { hasPlaceLabel } from "../features/place/hasPlace";
import { ProfileCoverImage } from "../features/profile/ProfileCoverImage";
import { ExplicitFlagButton, ExplicitVeil } from "../features/explicit/ExplicitVeil";

type CoverProps = {
  photos?: string[];
  coverPhoto?: string | null;
  /** Cuáles de `photos` van borrosas (fotos explícitas, si eligió taparlas), y si va borrosa `coverPhoto`. */
  photosBlur?: boolean[];
  coverBlur?: boolean;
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
};

export function ProfileCover({ photos, coverPhoto, photosBlur, coverBlur, displayName, age, status, back, aside, onFlag }: CoverProps) {
  const [selected, setSelected] = useState(0);
  // Fotos tapadas que se destaparon con "Ver foto" (cada una por separado, hasta salir del perfil)
  const [revealed, setRevealed] = useState<ReadonlySet<number>>(new Set());
  // Fotos de las que avisó que deberían estar tapadas: se le tapan en el momento
  const [flagged, setFlagged] = useState<ReadonlySet<number>>(new Set());
  const count = photos?.length ?? 0;
  const index = Math.min(selected, count - 1);
  const source = photos ? photos[index] : coverPhoto;
  const blurred = photos ? (Boolean(photosBlur?.[index]) || flagged.has(index)) && !revealed.has(index) : Boolean(coverBlur);
  const canFlag = Boolean(onFlag && photos && source && !photosBlur?.[index] && !flagged.has(index));
  const preview = source && source === coverPhoto ? `${source}?s=cover` : undefined;
  const fallback = displayName && <div className="profile__nophoto">{displayName.charAt(0).toUpperCase()}</div>;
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
      {photos && count > 1 && (
        <div className={back ? "profile__dots profile__dots--with-back" : "profile__dots"}>
          {photos.map((_, i) => (
            <button key={i} aria-label={`Foto ${i + 1}`} aria-current={i === index ? "true" : undefined} className={i === index ? "on" : ""} onClick={() => setSelected(i)} />
          ))}
        </div>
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
          <h1>{displayName}</h1>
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

type StatsInput = Pick<PublicProfile, "about" | "heightCm" | "weightKg" | "bodyType" | "position" | "relationship" | "pronouns" | "hasPlace" | "hivStatus" | "lastTested" | "tribes" | "lookingFor">;

export function ProfileStats({ p, empty = null }: { p: StatsInput; empty?: ReactNode }) {
  const rows: [string, string | null][] = [
    ["Altura", p.heightCm ? `${p.heightCm} cm` : null],
    ["Peso", p.weightKg ? `${p.weightKg} kg` : null],
    ["Contextura", p.bodyType],
    ["Rol", p.position],
    ["Relación", p.relationship],
    ["Pronombres", p.pronouns],
    ["Lugar", hasPlaceLabel(p.hasPlace)],
    ["Estado serológico", p.hivStatus],
    ["Último test", p.lastTested ? new Date(p.lastTested + "T12:00").toLocaleDateString("es-AR", { month: "long", year: "numeric" }) : null],
  ];
  const visible = rows.filter(([, v]) => v);
  if (!p.about && !visible.length && !p.tribes.length && !p.lookingFor.length) return empty;
  return (
    <>
      {p.about && <p className="profile__about">{p.about}</p>}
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
          <div className="chips">{p.tribes.map((t) => <span key={t} className="chip chip--static">{t}</span>)}</div>
        </section>
      )}
      {p.lookingFor.length > 0 && (
        <section className="profile__section">
          <h3>Busca</h3>
          <div className="chips">{p.lookingFor.map((t) => <span key={t} className="chip chip--static">{t}</span>)}</div>
        </section>
      )}
    </>
  );
}
