import { useState } from "react";
import { splitTemplates, type ReasonTemplate } from "@mortero/shared/reasonTemplates";

/** Elegir un texto armado. Reemplaza lo que haya escrito en el campo de abajo, que se puede editar. */
export function ReasonTemplateField({ templates, reason, onPick, disabled }: {
  templates: readonly ReasonTemplate[];
  /** Motivo del reporte: las plantillas que le corresponden van primero. */
  reason?: string;
  onPick: (text: string) => void;
  disabled?: boolean;
}) {
  const [picked, setPicked] = useState("");
  const { suggested, others } = splitTemplates(templates, reason);
  const options = (list: readonly ReasonTemplate[]) => list.map((t) => <option key={t.label} value={t.label}>{t.label}</option>);
  return (
    <label className="field">
      <span>Plantilla (después la podés editar)</span>
      <select className="input" value={picked} disabled={disabled} onChange={(e) => {
        setPicked(e.target.value);
        const template = templates.find((t) => t.label === e.target.value);
        if (template) onPick(template.text);
      }}>
        <option value="">Elegí una plantilla</option>
        {suggested.length > 0 && others.length > 0 ? (
          <>
            <optgroup label="Para este reporte">{options(suggested)}</optgroup>
            <optgroup label="Otras">{options(others)}</optgroup>
          </>
        ) : options(templates)}
      </select>
    </label>
  );
}
