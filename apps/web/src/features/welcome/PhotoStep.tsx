import { useRef, useState, type ChangeEvent, type RefObject } from "react";
import { upload } from "../../api";
import { useMe } from "../../App";
import { ImageIcon } from "../../components/Icons";
import { PhotoCrop } from "../../components/PhotoCrop";
import { aiFieldsFor } from "../photos/aiOrigin";
import { PHOTO_ACCEPT, preparePhotoForCrop } from "../photos/preparePhoto";

type Crop = { file: File; image: HTMLImageElement };

export function PhotoStep({ titleRef, onNext }: { titleRef: RefObject<HTMLHeadingElement | null>; onNext: () => void }) {
  const { me, reload } = useMe();
  const input = useRef<HTMLInputElement>(null);
  const [crop, setCrop] = useState<Crop | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const photo = me?.photos.find((p) => !p.isPrivate);

  async function select(e: ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    setError("");
    setPreparing(true);
    try {
      setCrop({ file, image: await preparePhotoForCrop(file) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos preparar la foto.");
    } finally {
      setPreparing(false);
    }
  }

  async function uploadCrop(original: File, cropped: File) {
    // El recorte pierde los metadatos: la marca de IA se lee del archivo original
    await upload("/me/photos", cropped, await aiFieldsFor(original));
    setCrop(null);
    await reload();
  }

  return (
    <>
      {photo ? <img className="welcome__photo" src={photo.thumb ?? photo.url} alt="Tu foto" /> : <span className="welcome__icon"><ImageIcon /></span>}
      <h1 className="auth__title" ref={titleRef} tabIndex={-1}>{photo ? "¡Quedó!" : "Subí una foto"}</h1>
      <p className="muted">
        {photo
          ? "Así te van a ver en Gente. Podés cambiarla o sumar más desde Yo."
          : "Con una foto es más fácil que te escriban. No hace falta que se te vea la cara: elegí una con la que te sientas bien."}
      </p>
      {!photo && <p className="muted small">Le borramos los metadatos, incluida la ubicación GPS.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <input ref={input} type="file" accept={PHOTO_ACCEPT} hidden onChange={select} />
      {photo ? (
        <button className="btn btn--primary" onClick={onNext}>Seguir</button>
      ) : (
        <>
          <button className="btn btn--primary" disabled={preparing} onClick={() => input.current?.click()}>
            {preparing ? "Preparando foto…" : "Elegir foto"}
          </button>
          <button className="btn btn--ghost" disabled={preparing} onClick={onNext}>Ahora no</button>
        </>
      )}
      {crop && (
        <PhotoCrop
          image={crop.image}
          fileName={crop.file.name}
          number={1}
          total={1}
          isPrivate={false}
          onSkip={() => setCrop(null)}
          onUpload={(file) => uploadCrop(crop.file, file)}
        />
      )}
    </>
  );
}
