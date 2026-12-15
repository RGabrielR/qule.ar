import type { Profile } from "../../api";

type Usernames = Pick<Profile, "instagramUsername" | "xUsername">;

// La dirección la armamos nosotros con el usuario ya validado en el API: el link siempre lleva a la red, nunca a
// otro sitio
const networks = [
  { key: "instagramUsername", label: "Instagram", max: 30, url: (user: string) => `https://www.instagram.com/${encodeURIComponent(user)}/` },
  { key: "xUsername", label: "X", max: 15, url: (user: string) => `https://x.com/${encodeURIComponent(user)}` },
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
        {networks.map(({ key, label, url }) => {
          const user = values[key];
          return user && (
            <div key={key}>
              <dt>{label}</dt>
              <dd><a href={url(user)} target="_blank" rel="noopener noreferrer">@{user}</a></dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
