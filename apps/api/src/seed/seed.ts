// Carga los datos del entorno de prueba: 100 personas, 5 grupos, chats, fotos y algo para moderar.
// Uso: ENTORNO=prueba SEED_PASSWORD=… npm run seed --workspace api [-- --borrar-todo]
// Con la base embebida (PGlite) hay que parar la app antes. Ver docs/STAGING.md.
import { closeDb, runMigrations } from "../db/index.js";
import { countPeople, loadTestData } from "./load.js";
import { whyNotSeed } from "./guard.js";
import { emailOf, ROLES } from "./datos.js";

try {
  const wipe = process.argv.includes("--borrar-todo");
  // Antes de tocar nada, ni siquiera las migraciones: si DATABASE_URL apunta a otra base por error, queda como estaba
  const blocked = whyNotSeed(process.env, { people: 0, others: 0 }, wipe);
  if (blocked) throw new Error(blocked);
  const full = whyNotSeed(process.env, await countPeople(), wipe);
  if (full) throw new Error(full);
  await runMigrations();
  const done = await loadTestData(process.env.SEED_PASSWORD!);
  console.log(`Listo: ${done.people} personas, ${done.groups} grupos, ${done.messages} mensajes y ${done.photos} fotos.`);
  for (const [role, n] of Object.entries(ROLES)) console.log(`  ${role.padEnd(10)} ${emailOf(n)}`);
  console.log("Todas entran con SEED_PASSWORD.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
