import { sql } from "drizzle-orm";
import { schema } from "./db/index.js";

/** Minúsculas y sin tildes, igual en la base y en lo que se busca: "Rocío" se encuentra con "rocio". */
const FROM = "áàäâéèëêíìïîóòöôúùüûñç";
const TO = "aaaaeeeeiiiioooouuuunc";
const plain = (s: string) => s.toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`)
  .replace(new RegExp(`[${FROM}]`, "g"), (ch) => TO[FROM.indexOf(ch)]);

export function profileNameMatches(query: string, prefix = "") {
  return sql`translate(lower(${schema.profile.displayName}), ${FROM}, ${TO}) like ${`${prefix}${plain(query)}%`}`;
}
