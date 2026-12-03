import { GROUP_AUDIO_MAX_BYTES, GROUP_AUDIO_MAX_SECONDS } from "@mortero/shared/groupAudio";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MicrophoneIcon } from "../../components/Icons";
import { VoicePlayer } from "../../components/VoicePlayer";
import { newMessageKey } from "../messages/outbox";

type Capture = { recorder: MediaRecorder; stream: MediaStream; timer: number };
type Draft = { file: File; key: string; url: string };

function stopTracks(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

export function GroupAudioComposer({ enabled, onSend, children }: {
  enabled: boolean;
  onSend: (file: File, key: string) => Promise<void>;
  children: (button: ReactNode) => ReactNode;
}) {
  const capture = useRef<Capture | null>(null);
  const generation = useRef(0);
  const [opening, setOpening] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const draftUrl = draft?.url;

  useEffect(() => {
    function release() {
      generation.current++;
      const current = capture.current;
      capture.current = null;
      if (!current) return;
      window.clearInterval(current.timer);
      if (current.recorder.state !== "inactive") current.recorder.stop();
      stopTracks(current.stream);
    }
    function onVisibility() {
      if (!document.hidden || !capture.current) return;
      release();
      setRemaining(null);
      setError("Se interrumpió la grabación. Podés grabar otra.");
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      release();
    };
  }, []);

  useEffect(() => () => { if (draftUrl) URL.revokeObjectURL(draftUrl); }, [draftUrl]);

  async function start() {
    const attempt = ++generation.current;
    setError("");
    setOpening(true);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (attempt !== generation.current || document.hidden) {
        stopTracks(stream);
        return;
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported?.(type));
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
      const started = performance.now();
      const chunks: Blob[] = [];
      let size = 0;
      let failed = false;
      recorder.ondataavailable = ({ data }) => {
        if (!data.size || failed) return;
        size += data.size;
        if (size <= GROUP_AUDIO_MAX_BYTES) chunks.push(data);
        else {
          failed = true;
          if (recorder.state !== "inactive") recorder.stop();
        }
      };
      recorder.onerror = () => {
        failed = true;
        if (recorder.state !== "inactive") recorder.stop();
      };
      recorder.onstop = () => {
        stopTracks(stream!);
        if (capture.current?.recorder !== recorder) return;
        window.clearInterval(capture.current.timer);
        capture.current = null;
        setRemaining(null);
        if (failed || !size) {
          setError("No se pudo guardar la grabación. Probá de nuevo.");
          return;
        }
        const file = new File(chunks, "nota-de-voz", { type: recorder.mimeType || chunks[0].type });
        setDraft({ file, key: newMessageKey(), url: URL.createObjectURL(file) });
      };
      recorder.start(250);
      const timer = window.setInterval(() => {
        const left = GROUP_AUDIO_MAX_SECONDS - (performance.now() - started) / 1000;
        if (left <= 0 && recorder.state !== "inactive") recorder.stop();
        setRemaining(Math.max(0, Math.ceil(left)));
      }, 100);
      capture.current = { recorder, stream, timer };
      setRemaining(GROUP_AUDIO_MAX_SECONDS);
    } catch (err) {
      if (stream) stopTracks(stream);
      if (attempt === generation.current) {
        setError(err instanceof DOMException && err.name === "NotAllowedError"
          ? "Habilitá el micrófono en el navegador para grabar."
          : "No se pudo iniciar la grabación. Probá de nuevo.");
      }
    } finally {
      if (attempt === generation.current) setOpening(false);
    }
  }

  async function send() {
    if (!draft || sending) return;
    setError("");
    setSending(true);
    try {
      await onSend(draft.file, draft.key);
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo mandar el audio. Probá de nuevo.");
    } finally {
      setSending(false);
    }
  }

  if (remaining !== null || draft || opening) {
    return (
      <div className="composer-voice">
        {opening && <div className="row">
          <p className="small" role="status">Esperando permiso del micrófono…</p>
          <button type="button" className="btn btn--small btn--ghost" onClick={() => {
            generation.current++;
            setOpening(false);
          }}>Cancelar</button>
        </div>}
        {remaining !== null && (
          <div className="row">
            <span className="small">Grabando · {remaining} s restantes</span>
            <button type="button" className="btn btn--small" onClick={() => {
              const recorder = capture.current?.recorder;
              if (recorder && recorder.state !== "inactive") recorder.stop();
            }}>Detener</button>
          </div>
        )}
        {draft && <>
          <VoicePlayer key={draft.url} src={draft.url} label="Escuchar antes de mandar" />
          <div className="row">
            <button type="button" className="btn btn--small btn--primary" disabled={sending} onClick={send}>
              {sending ? "Mandando…" : "Mandar audio"}
            </button>
            <button type="button" className="btn btn--small btn--ghost" disabled={sending} onClick={() => { setDraft(null); setError(""); }}>Descartar</button>
          </div>
        </>}
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    );
  }

  const supported = typeof MediaRecorder !== "undefined" && navigator.mediaDevices?.getUserMedia;
  return <>
    {error && <p className="error small composer-voice" role="alert">{error}</p>}
    {children(enabled && supported ? <div className="composer__action">
      <button type="button" className="iconbtn" aria-label="Grabar nota de voz" onClick={start}><MicrophoneIcon /></button>
    </div> : null)}
  </>;
}
