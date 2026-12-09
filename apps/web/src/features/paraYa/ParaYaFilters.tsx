import { DISTANCE_STEPS } from "@mortero/shared/nearby";
import { useState } from "react";
import { DialogFocus } from "../../components/DialogFocus";
import { useSheetExit } from "../../components/useSheetExit";
import { DistanceSlider, type DistanceAvailability } from "../distance/DistanceSlider";

export type ParaYaFilters = { order: "cerca" | "recientes"; withPhoto: boolean; maxKm?: number };

export const NO_FILTERS: ParaYaFilters = { order: "cerca", withPhoto: false };
const ORDERS = [["cerca", "Más cerca"], ["recientes", "Más recientes"]] as const;
const STORE_KEY = "mortero:filtros-para-ya";

/** Van aparte de los de Gente: lo que elegís acá no cambia la grilla. */
export function loadParaYaFilters(): ParaYaFilters {
  try {
    const x = JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}") as Partial<ParaYaFilters>;
    return {
      order: x.order === "recientes" ? "recientes" : "cerca",
      withPhoto: x.withPhoto === true,
      maxKm: DISTANCE_STEPS.find((s) => s === x.maxKm),
    };
  } catch {
    return NO_FILTERS;
  }
}

export function saveParaYaFilters(f: ParaYaFilters) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(f));
  } catch {
    // Sin lugar para guardarlos: valen hasta salir de la pestaña
  }
}

export function paraYaQuery(f: ParaYaFilters, offset = 0) {
  const q = new URLSearchParams({ paraya: "1", orden: f.order });
  if (f.withPhoto) q.set("withPhoto", "1");
  if (f.maxKm != null) q.set("maxKm", String(f.maxKm));
  if (offset) q.set("offset", String(offset));
  return `/nearby?${q}`;
}

export function ParaYaFilterSheet({ initial, distance, onApply, onClose }: {
  initial: ParaYaFilters; distance: DistanceAvailability; onApply: (f: ParaYaFilters) => void; onClose: () => void;
}) {
  const [f, setF] = useState(initial);
  const { close, backdrop } = useSheetExit(onClose);
  return (
    <div className="sheet-backdrop" {...backdrop}>
      <div className="sheet sheet--tall" role="dialog" aria-modal aria-labelledby="paraya-filters-title" onClick={(e) => e.stopPropagation()}>
        <DialogFocus onClose={close} />
        <div className="sheet__head">
          <h2 id="paraya-filters-title">Filtros</h2>
          <button className="linkbtn" onClick={() => setF(NO_FILTERS)}>Limpiar</button>
        </div>
        <div className="sheet__body form">
          <fieldset className="field">
            <legend>Ordenar por</legend>
            <div className="chips">
              {ORDERS.map(([order, label]) => (
                <button type="button" key={order} className={`chip ${f.order === order ? "chip--on" : ""}`} aria-pressed={f.order === order} onClick={() => setF({ ...f, order })}>{label}</button>
              ))}
            </div>
          </fieldset>
          <DistanceSlider value={f.maxKm} availability={distance} onChange={(maxKm) => setF({ ...f, maxKm })} />
          <label className="check">
            <input type="checkbox" checked={f.withPhoto} onChange={(e) => setF({ ...f, withPhoto: e.target.checked })} />
            <span>Solo con foto</span>
          </label>
          <p className="muted small">Cuentan las del perfil y las que subió a Para ya.</p>
        </div>
        <div className="row sheet__foot">
          <button className="btn" onClick={() => close()}>Cancelar</button>
          <button className="btn btn--primary" onClick={() => close(() => onApply(f))}>Aplicar</button>
        </div>
      </div>
    </div>
  );
}
