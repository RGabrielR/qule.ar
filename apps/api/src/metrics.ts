// Números de la app: dónde se frena la gente nueva, quiénes se quedan y quiénes no vuelven (docs/NUMEROS.md).
//
// - Salen de lo que la base ya tiene (altas, última vez que entró, si escribió). No se registra nada nuevo de nadie.
// - Solo se guarda el resultado sumado, sin IDs. Un total de menos de MIN_GROUP personas no se muestra.
// - Se calculan una vez por día, de madrugada, en el proceso líder. Abrir la página solo lee esa fila.
import { desc, lte, sql } from "drizzle-orm";
import { FIRST_WEEK_STEPS, type MetricsData, type MetricsResponse, type Share } from "@mortero/shared/metrics";
import { db, schema } from "./db/index.js";

const { metricDaily } = schema;

const DAY = 86_400_000;
const WEEKS = 12;
/** Menos personas que esto no se muestran: un porcentaje de cinco personas no dice nada y puede señalar a alguien. */
export const MIN_GROUP = 20;
/** A qué hora de Argentina se puede calcular: cuando hay menos gente. */
const FROM_HOUR = 5;
const TO_HOUR = 10;

/** La fecha y la hora en Argentina (UTC-3, sin horario de verano). */
const argentina = (now: number) => new Date(now - 3 * 3_600_000);
export const argentineDay = (now: number) => argentina(now).toISOString().slice(0, 10);

const share = (n: number, of: number): Share => (of < MIN_GROUP ? null : { n, of });

type WeekRow = {
  week: number; signups: number; confirmed: number; profiles: number; members: number;
  d1: number; d7: number; d30: number;
  gone: number; gone_talked: number; gone_unanswered: number; gone_unreplied: number;
} & Record<`${(typeof FIRST_WEEK_STEPS)[number]}${"" | "_members" | "_d7"}`, number>;

/** Calcula los números a esta hora. Cada semana son 7 días contados hacia atrás desde `now`. */
export async function computeMetrics(now = Date.now()): Promise<MetricsData> {
  const end = new Date(now).toISOString();
  const start = new Date(now - WEEKS * 7 * DAY).toISOString();
  const n = (condition: ReturnType<typeof sql>) => sql`count(*) filter (where ${condition})::int`;
  const perStep = FIRST_WEEK_STEPS.map((s) => {
    const [did, members, d7] = [s, `${s}_members`, `${s}_d7`].map((name) => sql.identifier(name));
    return sql`${n(sql`${did}`)} as ${did}, ${n(sql`member and ${did}`)} as ${members},
      ${n(sql`member and ${did} and seen >= joined + interval '7 days'`)} as ${d7}`;
  });

  return db.transaction(async (tx) => {
    // Si la base está ocupada, se deja para la próxima hora en vez de molestar. Y sin sumar procesos en paralelo.
    await tx.execute(sql`set local statement_timeout = '60s'`);
    await tx.execute(sql`set local max_parallel_workers_per_gather = 0`);
    const { rows: weeks } = await tx.execute(sql`
      with people as materialized (
        select u.id, u.created_at as joined, p.last_seen_at as seen, p.user_id is not null as has_profile,
          u.email_verified or p.user_id is not null as confirmed,
          -- A quien suspendió moderación no se lo cuenta entre quienes se quedan o se van
          p.user_id is not null and p.suspended_at is null as member,
          floor(extract(epoch from (${end}::timestamptz - u.created_at)) / 604800)::int as week
        from "user" u left join profile p on p.user_id = u.id
        where u.created_at > ${start}::timestamptz and u.created_at <= ${end}::timestamptz
      ), chats as materialized (
        select x.id,
          bool_or(x.mine) as wrote, bool_or(x.theirs) as received, bool_or(x.mine and x.theirs) as answered
        from (
          select w.id,
            exists (select 1 from direct_message m where m.conversation_id = c.id and m.sender_id = w.id
              and m.kind in ('text', 'photo') and m.created_at < w.joined + interval '7 days') as mine,
            exists (select 1 from direct_message m where m.conversation_id = c.id and m.sender_id <> w.id
              and m.kind in ('text', 'photo') and m.created_at < w.joined + interval '7 days') as theirs
          from people w join conversation c on c.user_a = w.id or c.user_b = w.id
          where w.has_profile and c.created_at < w.joined + interval '7 days'
        ) x group by x.id
      ), flags as (
        select w.*, coalesce(c.wrote, false) as wrote, coalesce(c.received, false) as received, coalesce(c.answered, false) as answered,
          exists (select 1 from photo f where f.user_id = w.id and not f.is_private and f.created_at < w.joined + interval '7 days') as photo,
          exists (select 1 from group_member g join "group" gr on gr.id = g.group_id
            where g.user_id = w.id and not gr.is_general and g.joined_at < w.joined + interval '7 days') as "group",
          exists (select 1 from toque t where t.from_id = w.id and t.created_at < w.joined + interval '7 days') as toque
        from people w left join chats c on c.id = w.id
      )
      select week, count(*)::int as signups, ${n(sql`confirmed`)} as confirmed, ${n(sql`has_profile`)} as profiles, ${n(sql`member`)} as members,
        ${n(sql`member and seen >= joined + interval '1 day'`)} as d1,
        ${n(sql`member and seen >= joined + interval '7 days'`)} as d7,
        ${n(sql`member and seen >= joined + interval '30 days'`)} as d30,
        ${n(sql`member and gone`)} as gone,
        ${n(sql`member and gone and answered`)} as gone_talked,
        ${n(sql`member and gone and wrote and not answered`)} as gone_unanswered,
        ${n(sql`member and gone and received and not wrote`)} as gone_unreplied,
        ${sql.join(perStep, sql`, `)}
      from (select *, seen < ${end}::timestamptz - interval '14 days' as gone from flags) f
      group by week order by week`) as unknown as { rows: WeekRow[] };

    const { rows: [active] } = await tx.execute(sql`
      select ${n(sql`last_seen_at > ${end}::timestamptz - interval '1 day'`)} as day,
        ${n(sql`last_seen_at > ${end}::timestamptz - interval '7 days'`)} as week,
        ${n(sql`last_seen_at > ${end}::timestamptz - interval '28 days'`)} as month
      from profile where suspended_at is null`) as unknown as { rows: { day: number; week: number; month: number }[] };

    const sum = (rows: WeekRow[], key: keyof WeekRow) => rows.reduce((total, r) => total + r[key], 0);
    // Las 4 semanas más nuevas que ya completaron su primera semana
    const recent = weeks.filter((w) => w.week >= 1 && w.week <= 4);
    const signups = sum(recent, "signups");
    // Para mirar quién volvió después de 7 días hace falta que haya pasado otra semana más: si no, la gente más
    // nueva parecería irse más solo porque todavía no tuvo tiempo de volver.
    const settled = weeks.filter((w) => w.week >= 2);
    const members = sum(settled, "members");
    const stayed = sum(settled, "d7");
    const gone = sum(settled, "gone");
    const [talked, unanswered, unreplied] = (["gone_talked", "gone_unanswered", "gone_unreplied"] as const).map((k) => sum(settled, k));

    return {
      active: { ...active, signups: sum(weeks.filter((w) => w.week === 0), "signups") },
      funnel: [
        { step: "confirmed" as const, share: share(sum(recent, "confirmed"), signups) },
        { step: "profile" as const, share: share(sum(recent, "profiles"), signups) },
        ...FIRST_WEEK_STEPS.map((step) => ({ step, share: share(sum(recent, step), signups) })),
      ],
      stays: FIRST_WEEK_STEPS.map((step) => {
        const did = sum(settled, `${step}_members`);
        const didStay = sum(settled, `${step}_d7`);
        return { step, did: share(didStay, did), didNot: share(stayed - didStay, members - did) };
      }),
      left: {
        total: gone,
        talked: share(talked, gone), unanswered: share(unanswered, gone), unreplied: share(unreplied, gone),
        silent: share(gone - talked - unanswered - unreplied, gone),
      },
      weeks: weeks.map((w) => ({
        from: argentineDay(now - (w.week + 1) * 7 * DAY),
        profiles: w.members,
        d1: w.week >= 1 ? share(w.d1, w.members) : null,
        d7: w.week >= 2 ? share(w.d7, w.members) : null,
        d30: w.week >= 6 ? share(w.d30, w.members) : null,
      })),
    };
  });
}

/** La tarea del líder: guarda los números del día, una sola vez y de madrugada. Devuelve si los calculó. */
export async function saveDailyMetrics(now = Date.now()): Promise<boolean> {
  const hour = argentina(now).getUTCHours();
  if (hour < FROM_HOUR || hour >= TO_HOUR) return false;
  const day = argentineDay(now);
  const [done] = await db.select({ day: metricDaily.day }).from(metricDaily).where(sql`${metricDaily.day} = ${day}`);
  if (done) return false;
  await db.insert(metricDaily).values({ day, data: await computeMetrics(now) }).onConflictDoNothing();
  return true;
}

/** Lo último que se calculó, y cuánta gente entraba una semana antes para comparar. */
export async function latestMetrics(): Promise<MetricsResponse> {
  const [last] = await db.select().from(metricDaily).orderBy(desc(metricDaily.day)).limit(1);
  if (!last) return { day: null };
  const weekBefore = new Date(Date.parse(last.day) - 7 * DAY).toISOString().slice(0, 10);
  const [before] = await db.select().from(metricDaily).where(lte(metricDaily.day, weekBefore)).orderBy(desc(metricDaily.day)).limit(1);
  return { day: last.day, data: last.data, previous: before ? { day: before.day, active: before.data.active } : null };
}
