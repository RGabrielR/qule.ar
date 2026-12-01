import type { Profile } from "../../api";

type Usernames = Pick<Profile, "instagramUsername" | "xUsername">;

const networks = [
  { key: "instagramUsername", label: "Instagram", max: 30 },
  { key: "xUsername", label: "X", max: 15 },
] as const;

export function SocialUsernameFields({ values, onChange }: {
  values: Usernames;
  onChange: (key: keyof Usernames, value: string | null) => void;
}) {
  return (
    <fieldset className="field">
      <legend>Tus redes (opcional)</legend>
      <div className="muted small">Usá tus propias cuentas. Quien pueda ver tu perfil también podrá ver estos usuarios.</div>
      {networks.map(({ key, label, max }) => (
        <label className="field" key={key}>
          <span>Usuario de {label}</span>
          <input className="input" maxLength={max + 1} autoCapitalize="none" spellCheck={false}
            value={values[key] ?? ""} onChange={(e) => onChange(key, e.currentTarget.value || null)} />
        </label>
      ))}
    </fieldset>
  );
}

export function SocialUsernames({ values }: { values: Usernames }) {
  return (
    <section className="profile__section">
      <h3>Redes</h3>
      <dl className="stats profile__social-usernames">
        {networks.map(({ key, label }) => values[key] && (
          <div key={key}><dt>{label}</dt><dd>@{values[key]}</dd></div>
        ))}
      </dl>
    </section>
  );
}
