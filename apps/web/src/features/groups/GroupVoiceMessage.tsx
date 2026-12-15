import { useRef, useState } from "react";
import { PauseIcon, PlayIcon } from "../../components/Icons";

// Cada barra marca un tramo igual de la duración. Su color indica si ya se reprodujo.
const bars = [8, 13, 10, 18, 22, 15, 9, 14, 19, 25, 20, 11, 15, 23, 27, 18,
  12, 8, 16, 24, 18, 12, 15, 22, 26, 16, 11, 17, 20, 13, 9, 6];

function formatTime(seconds: number) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function GroupVoiceMessage({ src, label, seconds, mine }: {
  src: string;
  label: string;
  seconds: number | null;
  mine: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(seconds ?? 0);
  const [elapsed, setElapsed] = useState(0);
  const [failed, setFailed] = useState(false);
  const progress = duration > 0 ? Math.min(elapsed / duration, 1) : 0;

  async function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    if (failed) audio.load();
    if (audio.ended) {
      audio.currentTime = 0;
      setElapsed(0);
    }
    setFailed(false);
    try {
      await audio.play();
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) setFailed(true);
    }
  }

  return (
    <div className={`bubble voice-bubble${mine ? " bubble--mine" : ""}`} role="group" aria-label={label}>
      <div className="voice-bubble__controls">
        <button type="button" className="iconbtn voice-bubble__toggle" onClick={toggle}
          aria-label={playing ? "Pausar audio" : "Reproducir audio"}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <div className="voice-bubble__track">
          <svg viewBox="0 0 128 28" preserveAspectRatio="none" aria-hidden="true">
            {bars.map((height, index) => <line key={index} data-played={progress > index / bars.length || undefined}
              x1={index * 4 + 2} x2={index * 4 + 2} y1={14 - height / 2} y2={14 + height / 2} />)}
          </svg>
          <input type="range" min="0" max={duration || 1} step="0.01" value={Math.min(elapsed, duration)}
            aria-label="Posición del audio" aria-valuetext={`${formatTime(elapsed)} de ${formatTime(duration)}`}
            disabled={!duration} onPointerDown={(event) => event.stopPropagation()} onChange={(event) => {
              const audio = audioRef.current;
              if (!audio) return;
              const target = Number(event.currentTarget.value);
              audio.currentTime = target;
              setElapsed(target);
            }} />
        </div>
        <span className="voice-bubble__time">{formatTime(playing || elapsed ? elapsed : duration)}</span>
      </div>
      <audio ref={audioRef} src={src} preload="none" hidden
        onLoadedMetadata={(event) => {
          if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration);
        }}
        onTimeUpdate={(event) => setElapsed(event.currentTarget.currentTime)}
        onSeeked={(event) => setElapsed(event.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => { setPlaying(false); setFailed(true); }} />
      {failed && <span className="small" role="status">No se pudo reproducir. Probá de nuevo.</span>}
    </div>
  );
}
