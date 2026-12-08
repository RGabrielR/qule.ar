import { PA_QULEAR_MAX_PHOTOS, PA_QULEAR_MINUTES, PA_QULEAR_TEXT_MAX } from "@mortero/shared/paQulear";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, upload, type MyPaQulear } from "../../api";
import { DialogFocus } from "../../components/DialogFocus";
import { CloseIcon, PlusIcon } from "../../components/Icons";
import { useSheetExit } from "../../components/useSheetExit";
import { aiFieldsFor } from "../photos/aiOrigin";
import { PHOTO_ACCEPT, preparePhotoForUpload } from "../photos/preparePhoto";

type Picked = { id: number; file: File; ai: Record<string, string>; url: string };

/** Hoja para arrancar la media hora (texto y fotos) o, si ya arrancó, sumar fotos. */
export function PaQulearSheet({ mine, onChange, onClose }: { mine: MyPaQulear; onChange: (x: MyPaQulear) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { close, backdrop } = useSheetExit(onClose);
  const input = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const started = mine.active != null;
  const room = PA_QULEAR_MAX_PHOTOS - (mine.active?.photos.length ?? 0) - photos.length;

  async function pick(files: File[]) {
    setBusy(true);
    setError("");
    try {
      for (const original of files.slice(0, room)) {
        const file = await preparePhotoForUpload(original);
        const ai = await aiFieldsFor(original);
        const url = URL.createObjectURL(file);
        urls.current.push(url);
        const id = nextId.current++;
        setPhotos((xs) => [...xs, { id, file, ai, url }]);
      }
      if (files.length > room) setError(`Podés poner hasta ${PA_QULEAR_MAX_PHOTOS} fotos`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!started) onChange(await api<MyPaQulear>("/pa-qulear", { method: "POST", json: { text } }));
      // De a una: si alguna falla, las que ya subieron quedan y se puede reintentar con el resto
      for (const p of photos) {
        onChange(await upload<MyPaQulear>("/pa-qulear/photos", p.file, p.ai));
        setPhotos((xs) => xs.filter((x) => x.id !== p.id));
      }
      close();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" {...backdrop} onClick={busy ? undefined : backdrop.onClick}>
      <form className="sheet" role="dialog" aria-modal aria-labelledby="paq-title" onClick={(e) => e.stopPropagation()} onSubmit={send}>
        <DialogFocus onClose={() => { if (!busy) close(); }} />
        <h2 id="paq-title">{started ? "Sumar fotos" : "Estoy pa' qulear"}</h2>
        {!started && (
          <>
            <p className="muted">Durante {PA_QULEAR_MINUTES} minutos, quien use qule.ar va a ver que estás con ganas ahora. Es una vez por día.</p>
            <label className="field">
              <span>Descripción (opcional)</span>
              <textarea className="input" rows={3} maxLength={PA_QULEAR_TEXT_MAX} placeholder="Qué tenés ganas de hacer" value={text} onChange={(e) => setText(e.target.value)} />
            </label>
          </>
        )}
        <div className="field">
          <span>Fotos (hasta {PA_QULEAR_MAX_PHOTOS})</span>
          <input ref={input} type="file" accept={PHOTO_ACCEPT} multiple hidden aria-label="Elegir fotos" onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = "";
            if (files.length) void pick(files);
          }} />
          <div className="photos">
            {photos.map((p, i) => (
              <div className="photos__item" key={p.id}>
                <img src={p.url} alt={`Foto ${i + 1}`} />
                <button type="button" className="photos__remove" disabled={busy} aria-label={`Sacar la foto ${i + 1}`} onClick={() => setPhotos((xs) => xs.filter((x) => x.id !== p.id))}><CloseIcon /></button>
              </div>
            ))}
            {room > 0 && <button type="button" className="photos__add" disabled={busy} onClick={() => input.current?.click()}><PlusIcon />Agregar</button>}
          </div>
        </div>
        <p className="muted small">La ve cualquiera en la app, así que no pongas tu dirección ni tu teléfono. Al terminar, se borra todo.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button type="button" className="btn" disabled={busy} onClick={() => close()}>Cancelar</button>
          <button className="btn btn--primary btn--grow" disabled={busy || (started && !photos.length)}>{busy ? "Un momento…" : started ? "Subir" : "Arrancar"}</button>
        </div>
      </form>
    </div>
  );
}
