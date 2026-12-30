/** Elegir si el grupo es abierto, al crearlo o editarlo: quien quiera entra sin que nadie acepte su solicitud. */
export function OpenGroupSetting({ open, onChange, newcomersSee }: {
  open: boolean;
  onChange: (open: boolean) => void;
  /** Si el grupo ya existe: quien entre ve todo lo que se habló, o solo desde que se abrió. */
  newcomersSee?: "all" | "since-open";
}) {
  const history = newcomersSee === "since-open"
    ? " y ve los mensajes desde que se abrió, no los anteriores. El chat lo avisa."
    : newcomersSee === "all" ? " y ve los mensajes anteriores." : ".";
  return (
    <div className="setting">
      <div>
        <b id="open-group-label">Grupo abierto</b>
        <p id="open-group-hint" className="muted small">
          {open
            ? `Cualquiera entra sin esperar aprobación${history} Si expulsás, rechazás o bloqueás a alguien, va a tener que pedir ingreso.`
            : "Se entra pidiendo ingreso o con una invitación, y lo aprobás vos o tus moderadores."}
        </p>
      </div>
      <button type="button" className={`switch ${open ? "switch--on" : ""}`} role="switch" aria-checked={open}
        aria-labelledby="open-group-label" aria-describedby="open-group-hint" onClick={() => onChange(!open)}>
        <span />
      </button>
    </div>
  );
}
