import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";

const run = promisify(execFile);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

async function cli(command, ...args) {
  const { stdout } = await run(`node_modules/.bin/${command}`, args);
  process.stdout.write(stdout);
}

async function adoptLegacyDatabase() {
  const { rows: [tables] } = await client.query("SELECT to_regclass('prisma.signatures') AS signatures");
  if (tables.signatures) {
    const result = await client.query("SELECT 1 FROM prisma.signatures WHERE space = 'app'");
    if (result.rowCount) return;
  }

  // Bootstrap empty databases through the same SQL history as existing ones.
  // It includes CHECK constraints that the generated contract cannot express.
  await cli("prisma7", "migrate", "deploy", "--config", "prisma7.config.ts");
  await cli("prisma", "db", "sign", "20261226T1151_adopt_existing", "--no-advance-ref");
}

await client.connect();
try {
  // Serialize first adoption and deployment across simultaneously starting replicas.
  await client.query("SELECT pg_advisory_lock(hashtext('sui-migration'))");
  await adoptLegacyDatabase();
  await cli("prisma", "db", "migrate", "--no-advance-ref");
  await cli("prisma", "db", "verify");
} finally {
  await client.end();
}
