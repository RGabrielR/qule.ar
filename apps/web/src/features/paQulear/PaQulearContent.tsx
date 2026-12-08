import { useState } from "react";
import type { PaQulear } from "../../api";
import { useMe } from "../../App";
import { AlbumGrid, AlbumViewer } from "../../components/AlbumViewer";
import { EyeOffIcon } from "../../components/Icons";

/** El texto y las fotos de un "pa' qulear". A quien eligió tapar las fotos explícitas se le muestran recién si las pide. */
export function PaQulearContent({ value, name, mine = false, onOpen }: {
  value: PaQulear; name: string; mine?: boolean;
  /** Para abrir las fotos desde afuera (el perfil tiene su propio visor, que frena el deslizar a otro perfil). */
  onOpen?: (start: number) => void;
}) {
  const { me } = useMe();
  const [revealed, setRevealed] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const veiled = !mine && !revealed && Boolean(me?.profile?.hideExplicit);
  const n = value.photos.length;
  return (
    <>
      {value.text && <p className="paq__text">{value.text}</p>}
      {n > 0 && (veiled ? (
        <button type="button" className="btn btn--small" onClick={() => setRevealed(true)}><EyeOffIcon /> {n === 1 ? "Ver la foto" : `Ver las ${n} fotos`}</button>
      ) : (
        <AlbumGrid items={value.photos} watermark={!mine} onOpen={onOpen ?? setViewing} />
      ))}
      {viewing != null && n > 0 && <AlbumViewer items={value.photos} start={viewing} title="Pa' qulear" ownerName={mine ? undefined : name} onClose={() => setViewing(null)} watermark={!mine} />}
    </>
  );
}
