import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { upload, type Story } from "../../api";
import { CameraIcon, CloseIcon, ImageIcon, RefreshIcon } from "../../components/Icons";
import { aiFieldsFor } from "../photos/aiOrigin";
import { PHOTO_ACCEPT, preparePhotoForUpload } from "../photos/preparePhoto";
import { newMessageKey } from "../messages/outbox";
import { StoryFrame } from "./StoryFrame";

/** El lado más largo de la foto que se saca con la cámara. Con esto entra de sobra en el límite del API. */
const MAX_CAPTURE_SIDE = 1600;
/** El visor muestra las historias en un marco 9:16: la cámara en vivo y la captura usan el mismo encuadre. */
const STORY_ASPECT = 9 / 16;

type CameraState = "starting" | "ready" | "paused" | "denied" | "unsupported" | "failed";

type Draft = {
  file: File;
  url: string;
  aiFields: Record<string, string>;
  /** La misma clave en los reintentos evita publicar dos veces la misma foto. */
  key: string;
};

function stopStream(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

function cameraError(err: unknown) {
  const denied = err instanceof DOMException
    && ["NotAllowedError", "SecurityError", "PermissionDeniedError"].includes(err.name);
  return denied
    ? "No nos diste permiso para usar la cámara. Podés elegir una foto de tu dispositivo."
    : "No pudimos prender la cámara. Podés elegir una foto de tu dispositivo.";
}

function messageOf(err: unknown) {
  return err instanceof Error && err.message ? err.message : "No pudimos publicar la historia. Probá de nuevo.";
}

/**
 * La cámara para publicar una historia. Pide la cámara al abrir, deja sacar la foto, repetirla y publicarla.
 * Si el equipo no tiene cámara, el navegador no la deja usar o no hay permiso, siempre queda elegir un archivo.
 * Al salir o esconder la app se apagan las pistas de la cámara (ver también GroupAudioComposer.tsx).
 */
export function StoryCameraView() {
  const navigate = useNavigate();
  const location = useLocation();
  const pageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const draftUrl = useRef<string | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const generation = useRef(0);
  const alive = useRef(true);

  const [camera, setCamera] = useState<CameraState>("starting");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState("");
  draftRef.current = draft;

  useLayoutEffect(() => {
    pageRef.current?.focus({ preventScroll: true });
  }, []);

  function releaseCamera() {
    const stream = streamRef.current;
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    if (stream) stopStream(stream);
  }

  async function startCamera() {
    const attempt = ++generation.current;
    releaseCamera();
    setError("");
    setCamera("starting");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera("unsupported");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "user" } },
        audio: false,
      });
      if (attempt !== generation.current || !alive.current) {
        stopStream(stream);
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }
      setCamera("ready");
    } catch (err) {
      if (attempt !== generation.current || !alive.current) return;
      setCamera(err instanceof DOMException && ["NotAllowedError", "SecurityError", "PermissionDeniedError"].includes(err.name)
        ? "denied"
        : "failed");
      setError(cameraError(err));
    }
  }

  useEffect(() => {
    alive.current = true;
    void startCamera();
    return () => {
      alive.current = false;
      generation.current++;
      releaseCamera();
      if (draftUrl.current) {
        URL.revokeObjectURL(draftUrl.current);
        draftUrl.current = null;
      }
    };
    // Solo al montar: la cámara se vuelve a prender desde los botones cuando hace falta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // El <video> aparece recién cuando la cámara está lista: hay que engancharle la pista en ese momento.
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (camera !== "ready" || !video || !stream || video.srcObject === stream) return;
    video.srcObject = stream;
    void video.play().catch(() => {});
  }, [camera]);

  // Si la app pasa a segundo plano, se apaga la cámara. La foto elegida no se pierde.
  useEffect(() => {
    function onVisibility() {
      if (!document.hidden) return;
      generation.current++;
      releaseCamera();
      if (!draftRef.current) setCamera("paused");
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  function setDraftFile(file: File, aiFields: Record<string, string>) {
    if (draftUrl.current) URL.revokeObjectURL(draftUrl.current);
    const url = URL.createObjectURL(file);
    draftUrl.current = url;
    setDraft({ file, url, aiFields, key: newMessageKey() });
  }

  async function chooseFile(file: File) {
    setPreparing(true);
    setError("");
    try {
      const aiFields = await aiFieldsFor(file);
      const prepared = await preparePhotoForUpload(file);
      if (!alive.current) return;
      setDraftFile(prepared, aiFields);
      generation.current++;
      releaseCamera();
      setCamera("paused");
    } catch (err) {
      if (!alive.current) return;
      setError(messageOf(err));
    } finally {
      if (alive.current) setPreparing(false);
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void chooseFile(file);
  }

  async function capture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || preparing) return;
    setError("");
    // Recorte centrado 9:16, igual que el `object-fit: cover` del video en vivo dentro del marco.
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    let sourceX = 0;
    let sourceY = 0;
    let cropWidth = sourceWidth;
    let cropHeight = sourceHeight;
    if (sourceWidth / sourceHeight > STORY_ASPECT) {
      cropWidth = sourceHeight * STORY_ASPECT;
      sourceX = (sourceWidth - cropWidth) / 2;
    } else {
      cropHeight = sourceWidth / STORY_ASPECT;
      sourceY = (sourceHeight - cropHeight) / 2;
    }
    const scale = Math.min(1, MAX_CAPTURE_SIDE / Math.max(cropWidth, cropHeight));
    const width = Math.max(1, Math.round(cropWidth * scale));
    const height = Math.max(1, Math.round(cropHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      setError("No pudimos sacar la foto. Probá de nuevo.");
      return;
    }
    context.drawImage(video, sourceX, sourceY, cropWidth, cropHeight, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!alive.current) return;
    if (!blob) {
      setError("No pudimos sacar la foto. Probá de nuevo.");
      return;
    }
    setDraftFile(new File([blob], "historia.jpg", { type: "image/jpeg" }), {});
    generation.current++;
    releaseCamera();
    setCamera("paused");
  }

  function repeat() {
    if (draftUrl.current) {
      URL.revokeObjectURL(draftUrl.current);
      draftUrl.current = null;
    }
    setDraft(null);
    setError("");
    void startCamera();
  }

  async function publish() {
    if (!draft || publishing) return;
    setPublishing(true);
    setError("");
    try {
      await upload<{ story: Story }>("/stories", draft.file, draft.aiFields, {
        "Idempotency-Key": draft.key,
      });
      navigate("/historias", { replace: true });
    } catch (err) {
      if (!alive.current) return;
      setError(messageOf(err));
      setPublishing(false);
    }
  }

  function close() {
    if (publishing) return;
    const from = location.state?.cameraFrom;
    navigate(typeof from === "string" && from.startsWith("/") && from !== "/historias/nueva" ? from : "/historias", { replace: true });
  }

  const live = camera === "ready";

  return (
    <div ref={pageRef} className="page story-camera" tabIndex={-1}>
      <header className="story-camera__bar">
        <button type="button" className="iconbtn story-camera__iconbtn" onClick={close} disabled={publishing} aria-label="Cerrar la cámara">
          <CloseIcon />
        </button>
        <div className="story-camera__heading">
          <h1 className="story-camera__title">Nueva historia</h1>
          <p className="story-camera__sub">Se ve durante 24 horas</p>
        </div>
        <span className="story-camera__spacer" aria-hidden="true" />
      </header>

      <div className="story-camera__stage">
        {draft ? (
          <StoryFrame fit="contain">
            <img className="story-camera__preview" src={draft.url} alt="Vista previa de tu historia" />
            <span className="story-camera__draft-label">Así se va a ver</span>
          </StoryFrame>
        ) : live ? (
          <StoryFrame fit="cover">
            <video ref={videoRef} className="story-camera__video" muted playsInline autoPlay aria-label="Vista de la cámara" />
          </StoryFrame>
        ) : camera === "starting" ? (
          <div className="story-camera__message" role="status">
            <span className="story-camera__spinner" aria-hidden="true" />
            <p>Prendiendo la cámara…</p>
          </div>
        ) : (
          <div className="story-camera__message" role={error ? "alert" : undefined}>
            <CameraIcon />
            <p>{error || "La cámara no está disponible en este navegador."}</p>
            {!error && <p className="story-camera__fallback-note">Podés elegir una foto de tu dispositivo.</p>}
          </div>
        )}
      </div>

      {error && (draft || live) && <p className="story-camera__error" role="alert">{error}</p>}

      <div className="story-camera__controls">
        {draft ? (
          <>
            <button type="button" className="btn story-camera__secondary" onClick={repeat} disabled={publishing}>
              <RefreshIcon /> Repetir
            </button>
            <button type="button" className="btn btn--primary" onClick={publish} disabled={publishing}>
              {publishing ? "Publicando…" : "Publicar"}
            </button>
          </>
        ) : live ? (
          <>
            <button type="button" className="iconbtn story-camera__file" onClick={() => fileRef.current?.click()} disabled={preparing} aria-label={preparing ? "Preparando la foto" : "Elegir una foto"}>
              <ImageIcon />
            </button>
            <button type="button" className="story-camera__shutter" onClick={capture} disabled={preparing} aria-label="Sacar la foto" />
            <span className="story-camera__slot" aria-hidden="true" />
          </>
        ) : (
          <>
            <button type="button" className="btn story-camera__secondary" onClick={() => fileRef.current?.click()} disabled={preparing}>
              <ImageIcon /> {preparing ? "Preparando…" : "Elegir una foto"}
            </button>
            {(camera === "denied" || camera === "failed" || camera === "paused") && (
              <button type="button" className="btn story-camera__secondary" onClick={startCamera}>
                <CameraIcon /> Prender la cámara
              </button>
            )}
          </>
        )}
      </div>

      <p className="story-camera__hint">Tu historia se borra sola a las 24 horas.</p>
      <input ref={fileRef} type="file" accept={PHOTO_ACCEPT} hidden onChange={onFile} />
    </div>
  );
}
