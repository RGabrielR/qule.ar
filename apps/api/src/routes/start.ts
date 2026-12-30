// Lo que la app necesita apenas se abre, además de la pantalla: grupos, invitaciones, bandeja y toques sin ver.
// Antes eran cuatro pedidos, y cada uno volvía a revisar la sesión, la cuenta y el perfil. Cada lista se sigue
// pudiendo pedir sola, para actualizarla. En la web: features/navigation/startData.ts.
import { Hono } from "hono";
import { requireProfile, requireUser, type AppEnv } from "../lib.js";
import { groupsOf, invitesOf } from "./groups.js";
import { inboxOf } from "./social.js";
import { unseenToquesOf } from "./toques.js";

export const startRoutes = new Hono<AppEnv>();

startRoutes.get("/start", requireUser, requireProfile, async (c) => {
  const { id } = c.get("user");
  const [groups, invites, conversations, toques] = await Promise.all([groupsOf(id), invitesOf(id), inboxOf(id), unseenToquesOf(id)]);
  c.header("Cache-Control", "no-store");
  return c.json({ groups, invites, conversations, toques });
});
