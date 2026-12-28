import { EXPLICIT_LABELS } from "./nudenet.js";

/**
 * Calibración del modelo de fotos explícitas con las decisiones de moderación.
 *
 * Cada foto que moderación revisó (porque el modelo la marcó, porque quien la subió pidió revisión o porque alguien
 * avisó que debería estar tapada) es un ejemplo con la respuesta correcta. Con eso se mide cuántas veces se equivoca
 * el modelo con el puntaje mínimo de ahora y cuál puntaje se equivocaría menos.
 *
 * Cuando haya unas CALIBRATION_GOAL decisiones, se abre un PR que cambia DEFAULT_MIN_SCORE (queue.ts) con estos
 * números (ver docs/MODERACION.md, "Calibrar el modelo"). Lo que se comparte, también con NudeNet, son solo números:
 * las fotos nunca salen del servidor.
 */
export const CALIBRATION_GOAL = 150;

/** Cuánto por debajo del puntaje mínimo llega el tramo de las "dudosas": las que el modelo casi marca. */
const DOUBTFUL_BAND = 0.1;
export const doubtfulFrom = (minScore: number) => Math.max(0, Math.round((minScore - DOUBTFUL_BAND) * 100) / 100);

export type Decision = { score: number; explicit: boolean; labels: Record<string, number> | null };

type Errors = { threshold: number; tappedWrongly: number; missed: number };

const errorsAt = (rows: Decision[], threshold: number): Errors => ({
  threshold,
  // El modelo la tapaba y moderación dijo que no es explícita
  tappedWrongly: rows.filter((r) => r.score >= threshold && !r.explicit).length,
  // El modelo no la tapaba y moderación dijo que sí
  missed: rows.filter((r) => r.score < threshold && r.explicit).length,
});

/**
 * Resumen para moderación y para el PR de calibración.
 * - current: errores con el puntaje mínimo de ahora.
 * - suggested: el puntaje (de 0,05 en 0,05) con menos errores en total; si empata, el más cercano al actual.
 * - doubtful: de las que el modelo casi marca, cuántas se decidieron y cuántas eran explícitas. Con todas revisadas, dice
 *   si conviene bajar el puntaje mínimo hasta `from`.
 * - missedLabels: en las explícitas que el modelo no tapó, qué creyó ver. Por ejemplo, "BUTTOCKS_COVERED" en una
 *   foto con el culo al descubierto. Es lo que sirve para mejorar el modelo (o contarle a NudeNet).
 * - wronglyLabels: en las que tapó de más, qué clase explícita creyó ver.
 */
export function summarize(rows: Decision[], current: number) {
  const now = errorsAt(rows, current);
  let suggested = now;
  for (let i = 1; i < 20; i++) {
    const t = Math.round(i * 5) / 100;
    const e = errorsAt(rows, t);
    const total = (x: Errors) => x.tappedWrongly + x.missed;
    if (total(e) < total(suggested) || (total(e) === total(suggested) && Math.abs(t - current) < Math.abs(suggested.threshold - current))) {
      suggested = e;
    }
  }
  const count = (list: Decision[], pick: (labels: Record<string, number>) => string | null) => {
    const tally = new Map<string, number>();
    for (const r of list) {
      const label = r.labels ? pick(r.labels) : null;
      if (label) tally.set(label, (tally.get(label) ?? 0) + 1);
    }
    return [...tally].map(([label, n]) => ({ label, count: n })).sort((a, b) => b.count - a.count);
  };
  const top = (labels: Record<string, number>, only?: (l: string) => boolean) =>
    Object.entries(labels).filter(([l]) => !only || only(l)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const from = doubtfulFrom(current);
  const doubtful = rows.filter((r) => r.score >= from && r.score < current);
  return {
    decisions: rows.length,
    explicit: rows.filter((r) => r.explicit).length,
    goal: CALIBRATION_GOAL,
    current: now,
    suggested,
    doubtful: { from, decisions: doubtful.length, explicit: doubtful.filter((r) => r.explicit).length },
    missedLabels: count(rows.filter((r) => r.score < current && r.explicit), (l) => top(l)),
    wronglyLabels: count(rows.filter((r) => r.score >= current && !r.explicit), (l) => top(l, (x) => EXPLICIT_LABELS.has(x))),
  };
}
