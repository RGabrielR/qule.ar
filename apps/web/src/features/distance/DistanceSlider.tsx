import { useId } from "react";
import { Link } from "react-router";
import { DISTANCE_STEPS } from "@mortero/shared/nearby";

/**
 * Barrita de distancia máxima de los filtros de Gente: 1, 2, 5, 10, 25 y 50 km, y al final "sin límite".
 * Se puede usar solo si tenés ubicación y mostrás tu distancia: el filtro sale de la misma distancia que se ve en
 * cada ficha, así que sin eso no hay nada que comparar (el servidor también lo ignora).
 */
export type DistanceAvailability = "ok" | "no-location" | "hidden";

const LAST = DISTANCE_STEPS.length; // la parada de "sin límite"

export const distanceText = (km: number | undefined) => (km == null ? "Sin límite" : `Hasta ${km} km`);

export function DistanceSlider({ value, onChange, availability }: {
  value: number | undefined;
  onChange: (km: number | undefined) => void;
  availability: DistanceAvailability;
}) {
  const id = useId();
  const disabled = availability !== "ok";
  const found = value == null ? -1 : DISTANCE_STEPS.findIndex((s) => value <= s);
  const index = found < 0 ? LAST : found;
  const km = index === LAST ? undefined : DISTANCE_STEPS[index];
  const text = distanceText(km);

  return (
    <div className={`field distance${disabled ? " distance--off" : ""}`}>
      <div className="distance__head">
        <label htmlFor={id}>Distancia</label>
        <span className="distance__value" aria-hidden="true">{disabled ? "Sin límite" : text}</span>
      </div>
      <div className="distance__slider">
        <span className="distance__track" aria-hidden="true">
          <span className="distance__fill" style={{ width: `${((disabled ? LAST : index) / LAST) * 100}%` }} />
        </span>
        <input
          id={id}
          className="distance__input"
          type="range"
          min={0}
          max={LAST}
          step={1}
          value={disabled ? LAST : index}
          disabled={disabled}
          aria-valuetext={disabled ? "Sin límite" : text}
          aria-describedby={disabled ? `${id}-off` : undefined}
          onChange={(e) => {
            const i = Number(e.currentTarget.value);
            onChange(i >= LAST ? undefined : DISTANCE_STEPS[i]);
          }}
        />
      </div>
      <div className="distance__scale muted" aria-hidden="true">
        <span>{DISTANCE_STEPS[0]} km</span>
        <span>Sin límite</span>
      </div>
      {availability === "no-location" && (
        <p id={`${id}-off`} className="muted small">Compartí tu ubicación en Gente para filtrar por distancia.</p>
      )}
      {availability === "hidden" && (
        <p id={`${id}-off`} className="muted small">
          Para filtrar por distancia, mostrá la tuya en <Link to="/yo/configuracion">Configuración</Link>.
        </p>
      )}
      {availability === "ok" && km != null && (
        <p className="muted small">Quien esconde su distancia no aparece con este filtro.</p>
      )}
    </div>
  );
}
