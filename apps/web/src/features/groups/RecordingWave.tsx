import { useEffect, useRef } from "react";

const bars = Array.from({ length: 32 }, (_, index) => index);
const center = 14;
const quiet = 2;

export function RecordingWave({ context, stream }: { context: AudioContext | null; stream: MediaStream }) {
  const wave = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!context || !wave.current) return;
    const lines = [...wave.current.querySelectorAll("line")];
    const source = context.createMediaStreamSource(stream);
    const meter = context.createAnalyser();
    meter.fftSize = 512;
    source.connect(meter);
    const samples = new Float32Array(meter.fftSize);
    const history = lines.map(() => quiet);
    const interval = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 140 : 48;

    const timer = window.setInterval(() => {
      meter.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += sample * sample;
      const level = Math.sqrt(energy / samples.length);
      const height = quiet + Math.min(24, level * 62);
      history.shift();
      history.push(height);
      for (const [index, line] of lines.entries()) {
        line.setAttribute("y1", String(center - history[index] / 2));
        line.setAttribute("y2", String(center + history[index] / 2));
      }
    }, interval);

    return () => {
      window.clearInterval(timer);
      source.disconnect();
      meter.disconnect();
    };
  }, [context, stream]);

  return (
    <svg ref={wave} className="composer-voice__wave" viewBox="0 0 128 28" preserveAspectRatio="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      {bars.map((index) => <line key={index} x1={index * 4 + 2} x2={index * 4 + 2} y1={center - quiet / 2} y2={center + quiet / 2} />)}
    </svg>
  );
}
