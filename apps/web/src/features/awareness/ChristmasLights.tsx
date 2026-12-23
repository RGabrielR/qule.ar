import { useId } from "react";

/**
 * Una tira de lucecitas de Navidad: un cable que cuelga y foquitos rojos, dorados y verdes que titilan despacio.
 * Es solo adorno: los lectores de pantalla no la leen. Sin animación si la persona pidió menos movimiento.
 */
const BULBS = [
  { x: 18, color: "red" },
  { x: 54, color: "gold" },
  { x: 90, color: "green" },
] as const;

export function ChristmasLights({ className = "" }: { className?: string }) {
  const id = useId();
  return (
    <svg className={`xmas-lights ${className}`.trim()} aria-hidden="true" focusable="false" width="100%" height="22">
      <defs>
        <pattern id={id} width="108" height="22" patternUnits="userSpaceOnUse">
          <path className="xmas-lights__wire" d="M 0 3 Q 18 11 36 3 Q 54 11 72 3 Q 90 11 108 3" />
          {BULBS.map((b, i) => (
            <g key={b.x} className={`xmas-lights__bulb xmas-lights__bulb--${b.color} xmas-lights__bulb--${i % 2 ? "b" : "a"}`}>
              <rect className="xmas-lights__socket" x={b.x - 2.5} y={6} width={5} height={4} rx={1} />
              <ellipse cx={b.x} cy={14.5} rx={4} ry={5.5} />
            </g>
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="22" fill={`url(#${id})`} />
    </svg>
  );
}
