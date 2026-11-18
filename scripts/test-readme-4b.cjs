const { execSync } = require('child_process');
const { Client } = require('pg');
const fs = require('fs');

const adminUrl = 'postgresql://harukaizen:harukaizen_local_secret@localhost:5432/postgres';
const testDbName = 'harukaizen_legacy_copy';
const legacyDbUrl = `postgresql://harukaizen:harukaizen_local_secret@localhost:5432/${testDbName}?schema=public`;

async function run() {
  function createClient(url) {
    const c = new Client({ connectionString: url });
    c.on('error', () => {});
    return c;
  }

  console.log('=== STEP 1: Creazione database di test per simulazione legacy ===');
  const adminClient = createClient(adminUrl);
  await adminClient.connect();
  await adminClient.query(`DROP DATABASE IF EXISTS ${testDbName} WITH (FORCE);`);
  await adminClient.query(`CREATE DATABASE ${testDbName};`);
  await adminClient.end();
  console.log(`Database ${testDbName} creato.`);

  console.log('\n=== STEP 2: Inizializzazione schema legacy e simulazione migrazioni ottobre ===');
  const sqlInit = fs.readFileSync('prisma/migrations/0_init/migration.sql', 'utf8');
  const initClient = createClient(legacyDbUrl);
  await initClient.connect();
  await initClient.query(sqlInit);
  await initClient.end();
  console.log('Schema 0_init applicato come stato legacy pre-migrazioni.');

  const client = createClient(legacyDbUrl);
  await client.connect();

  // Simula l'enum SetType legacy con valore 'DROP'
  await client.query(`ALTER TYPE "SetType" ADD VALUE IF NOT EXISTS 'DROP';`);

  // Crea la tabella _prisma_migrations se non esiste e inserisce le migrazioni di ottobre
  await client.query(`
    CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      "id" VARCHAR(36) PRIMARY KEY,
      "checksum" VARCHAR(64) NOT NULL,
      "finished_at" TIMESTAMPTZ,
      "migration_name" VARCHAR(255) NOT NULL,
      "logs" TEXT,
      "rolled_back_at" TIMESTAMPTZ,
      "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "applied_steps_count" INTEGER NOT NULL DEFAULT 0
    );
  `);

  await client.query(`
    INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "applied_steps_count")
    VALUES 
      ('11111111-1111-1111-1111-111111111111', 'fakechecksum1', now(), '20261020225712_add_ai_rag_sandbox', 1),
      ('22222222-2222-2222-2222-222222222222', 'fakechecksum2', now(), '20261021001500_add_offline_sync_idempotency', 1);
  `);

  // Crea un log di test
  const userRes = await client.query(`INSERT INTO "users" ("id", "email", "auth_provider", "updated_at") VALUES ('test-u-1', 'legacy@test.local', 'local', now()) RETURNING id;`);
  await client.query(`INSERT INTO "workout_logs" ("id", "user_id", "day_name_snapshot", "date", "updated_at") VALUES ('log-legacy-1', 'test-u-1', 'Legacy Workout', now(), now());`);

  const beforeRows = await client.query('SELECT migration_name FROM "_prisma_migrations";');
  console.log('Migrazioni presenti prima della procedura:', beforeRows.rows.map(r => r.migration_name));
  await client.end();

  console.log('\n=== STEP 3: Esecuzione procedura README 4B ===');
  console.log('-> 3.1: Applicazione migrate-settype.sql');
  const sqlSetType = fs.readFileSync('scripts/migrate-settype.sql', 'utf8');
  const setTypeClient = createClient(legacyDbUrl);
  await setTypeClient.connect();
  await setTypeClient.query(sqlSetType);
  await setTypeClient.end();
  console.log('Script migrate-settype.sql applicato con successo.');

  console.log('-> 3.2: Rimozione MIRATA delle sole migrazioni di ottobre da _prisma_migrations');
  const cleanClient = createClient(legacyDbUrl);
  await cleanClient.connect();
  const deleteRes = await cleanClient.query(`
    DELETE FROM "_prisma_migrations" WHERE "migration_name" IN (
      '20261020225712_add_ai_rag_sandbox',
      '20261021001500_add_offline_sync_idempotency'
    );
  `);
  console.log(`Righe rimosse da _prisma_migrations: ${deleteRes.rowCount}`);
  await cleanClient.end();

  console.log('-> 3.3: Risoluzione baseline 0_init');
  execSync(`npx prisma migrate resolve --applied 0_init`, {
    env: { ...process.env, DATABASE_URL: legacyDbUrl },
    stdio: 'inherit'
  });

  console.log('-> 3.4: Deploy migrazioni successive (add_calorie_model_v2)');
  execSync(`npx prisma migrate deploy`, {
    env: { ...process.env, DATABASE_URL: legacyDbUrl },
    stdio: 'inherit'
  });

  console.log('-> 3.5: Verifica stato migrate');
  execSync(`npx prisma migrate status`, {
    env: { ...process.env, DATABASE_URL: legacyDbUrl },
    stdio: 'inherit'
  });

  console.log('\n=== STEP 4: Verifica integrità dati storici su copia ===');
  const verifyClient = createClient(legacyDbUrl);
  await verifyClient.connect();
  const logRows = await verifyClient.query('SELECT id, calorie_model_version, gross_calories_burned FROM "workout_logs";');
  console.log('Log storici dopo migrazione v2:', logRows.rows);

  const finalMigrations = await verifyClient.query('SELECT migration_name, finished_at FROM "_prisma_migrations";');
  console.log('Migrazioni registrate nel database finale:', finalMigrations.rows.map(r => r.migration_name));
  await verifyClient.end();

  console.log('\n=== PULIZIA FINALE ===');
  const cleanupClient = createClient(adminUrl);
  await cleanupClient.connect();
  await cleanupClient.query(`DROP DATABASE IF EXISTS ${testDbName} WITH (FORCE);`);
  await cleanupClient.end();
  console.log(`Database temporaneo ${testDbName} rimosso con successo.`);
}

run().catch(err => {
  console.error('ERRORE PROCEDURA:', err);
  process.exit(1);
});
