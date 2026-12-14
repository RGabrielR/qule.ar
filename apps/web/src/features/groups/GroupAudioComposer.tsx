import { GROUP_AUDIO_MAX_BYTES, GROUP_AUDIO_MAX_SECONDS } from "@mortero/shared/groupAudio";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MicrophoneIcon, SendIcon, TrashIcon } from "../../components/Icons";
import { newMessageKey } from "../messages/outbox";
import { AudioNoticeDialog } from "./AudioNoticeDialog";
import { RecordingWave } from "./RecordingWave";

const noticeKey = (userId: string) => `mortero:aviso-audios:${userId}`;

function noticeSeen(userId: string) {
  try {
    return localStorage.getItem(noticeKey(userId)) === "1";
  } catch {
    return false;
  }
}

type Mode = "idle" | "opening" | "recording" | "finishing" | "sending" | "ready";
type Capture = { recorder: MediaRecorder; stream: MediaStream; timer: number; sendOnStop: boolean };
type Draft = { file: File; key: string };

function stopTracks(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

export function GroupAudioComposer({ userId, enabled, hasText, onTextPointerDown, onSend, children }: {
  userId: string;
  enabled: boolean;
  hasText: boolean;
  onTextPointerDown: () => void;
  onSend: (file: File, key: string) => Promise<void>;
  children: ReactNode;
}) {
  const capture = useRef<Capture | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const generation = useRef(0);
  const [mode, setMode] = useState<Mode>("idle");
  const [seconds, setSeconds] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(false);

  function closeWave() {
    const context = audioContext.current;
    audioContext.current = null;
    if (context && context.state !== "closed") void context.close().catch(() => {});
  }

  function release() {
    generation.current++;
    const current = capture.current;
    capture.current = null;
    if (current) {
      window.clearInterval(current.timer);
      if (current.recorder.state !== "inactive") current.recorder.stop();
      stopTracks(current.stream);
    }
    closeWave();
  }

  useEffect(() => {
    function onVisibility() {
      if (!document.hidden || !capture.current || capture.current.sendOnStop) return;
      release();
      setMode("idle");
      setError("Se interrumpió la grabación. Podés grabar otra.");
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      release();
    };
  }, []);

  function discard() {
    release();
    setMode("idle");
    setDraft(null);
    setError("");
  }

  async function send(recorded: Draft) {
    const attempt = generation.current;
    setError("");
    setDraft(recorded);
    setMode("sending");
    try {
      await onSend(recorded.file, recorded.key);
      if (attempt !== generation.current) return;
      setDraft(null);
      setMode("idle");
    } catch (err) {
      if (attempt !== generation.current) return;
      setError(err instanceof Error ? err.message : "No se pudo mandar el audio. Probá de nuevo.");
      setMode("ready");
    }
  }

  async function start() {
    const attempt = ++generation.current;
    setError("");
    setSeconds(0);
    setMode("opening");
    try {
      // Abrir el contexto al tocar el micrófono conserva el gesto de usuario que pide WebKit.
      audioContext.current = new AudioContext();
      void audioContext.current.resume().catch(() => {});
    } catch {
      // Si el medidor no está disponible, la grabación igual puede funcionar.
    }
    let stream: MediaStream | undefined;
    try {
      const activeStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      stream = activeStream;
      if (attempt !== generation.current) {
        stopTracks(activeStream);
        return;
      }
      if (document.hidden) {
        stopTracks(activeStream);
        discard();
        return;
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported?.(type));
      const recorder = new MediaRecorder(activeStream, { mimeType, audioBitsPerSecond: 64_000 });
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
        const current = capture.current;
        if (current?.recorder !== recorder) return;
        window.clearInterval(current.timer);
        stopTracks(activeStream);
        closeWave();
        capture.current = null;
        if (failed || !size) {
          setMode("idle");
          setError("No se pudo guardar la grabación. Probá de nuevo.");
          return;
        }
        const file = new File(chunks, "nota-de-voz", { type: recorder.mimeType || chunks[0].type });
        const recorded = { file, key: newMessageKey() };
        if (current.sendOnStop) void send(recorded);
        else {
          // Al llegar al límite, queda lista. Solo se manda al tocar el botón.
          setDraft(recorded);
          setMode("ready");
        }
      };
      recorder.start(250);
      const timer = window.setInterval(() => {
        const elapsed = (performance.now() - started) / 1000;
        setSeconds(Math.min(GROUP_AUDIO_MAX_SECONDS, Math.floor(elapsed)));
        if (elapsed >= GROUP_AUDIO_MAX_SECONDS && recorder.state !== "inactive") recorder.stop();
      }, 100);
      capture.current = { recorder, stream: activeStream, timer, sendOnStop: false };
      setMode("recording");
    } catch (err) {
      if (stream) stopTracks(stream);
      if (attempt !== generation.current) return;
      closeWave();
      setMode("idle");
      setError(err instanceof DOMException && err.name === "NotAllowedError"
        ? "Habilitá el micrófono en el navegador para grabar."
        : "No se pudo iniciar la grabación. Probá de nuevo.");
    }
  }

  function acceptNotice() {
    try {
      localStorage.setItem(noticeKey(userId), "1");
    } catch {
      // Sin almacenamiento, el aviso vuelve a aparecer la próxima vez
    }
    setNotice(false);
    void start();
  }

  function finishAndSend() {
    const current = capture.current;
    if (!current || current.recorder.state === "inactive") return;
    current.sendOnStop = true;
    setMode("finishing");
    current.recorder.stop();
  }

  const supported = typeof MediaRecorder !== "undefined" && navigator.mediaDevices?.getUserMedia;
  const microphone = mode === "idle" && !hasText && enabled && !!supported;
  const textSubmit = mode === "idle" && !microphone;
  const busy = mode === "opening" || mode === "finishing" || mode === "sending";
  const action = microphone ? () => noticeSeen(userId) ? start() : setNotice(true) : mode === "recording" ? finishAndSend : mode === "ready" && draft ? () => send(draft) : undefined;
  const label = mode === "opening" ? "Esperando micrófono"
    : mode === "finishing" || mode === "sending" ? "Mandando audio"
    : microphone ? "Grabar nota de voz"
    : mode === "recording" || mode === "ready" ? "Mandar audio" : "Mandar";
  const active = capture.current;
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return <>
    {notice && createPortal(<AudioNoticeDialog onAccept={acceptNotice} onClose={() => setNotice(false)} />, document.body)}
    {error && <p className="error small composer-voice-error" role="alert">{error}</p>}
    <div className="composer__row">
      {mode === "idle" ? children : (
        <div className="composer-voice" data-recording={mode === "recording" || undefined}>
          <button type="button" className="iconbtn" aria-label="Descartar audio" disabled={mode === "finishing" || mode === "sending"} onClick={discard}>
            <TrashIcon />
          </button>
          {mode === "recording" && active ? <>
            <span className="composer-voice__time" aria-label="Tiempo de grabación">{time}</span>
            <RecordingWave context={audioContext.current} stream={active.stream} />
          </> : (
            <span className="composer-voice__status small" role="status">
              {mode === "opening" ? "Esperando permiso del micrófono…" : mode === "ready" ? "Nota lista para mandar" : "Mandando audio…"}
            </span>
          )}
        </div>
      )}
      <div className="composer__action">
        <button className="sendbtn" type={textSubmit ? "submit" : "button"} aria-label={label}
          disabled={busy || (textSubmit && !hasText)} onClick={action}
          onPointerDown={textSubmit ? onTextPointerDown : undefined}
          onMouseDown={textSubmit ? (event) => event.preventDefault() : undefined}>
          {microphone || mode === "opening" ? <MicrophoneIcon /> : <SendIcon />}
        </button>
      </div>
    </div>
  </>;
}
