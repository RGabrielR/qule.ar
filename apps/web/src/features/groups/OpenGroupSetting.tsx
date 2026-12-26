/** Elegir si el grupo es abierto, al crearlo o editarlo: quien quiera entra sin que nadie acepte su solicitud. */
export function OpenGroupSetting({ open, onChange, existing }: {
  open: boolean;
  onChange: (open: boolean) => void;
  /** El grupo ya existe: quien entre ve también lo que se habló antes. */
  existing?: boolean;
}) {
  return (
    <div className="setting">
      <div>
        <b id="open-group-label">Grupo abierto</b>
        <p id="open-group-hint" className="muted small">
          {open
            ? `Cualquiera entra sin esperar aprobación${existing ? " y ve los mensajes anteriores" : ""}. Si expulsás, rechazás o bloqueás a alguien, va a tener que pedir ingreso.`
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
