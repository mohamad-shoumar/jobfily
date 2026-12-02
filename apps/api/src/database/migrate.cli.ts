import { loadConfig } from '../config/config.js';
import { createDatabase } from './database.js';
import { migrateDown, migrateToLatest } from './migrator.js';

const direction = process.argv[2] ?? 'up';
const config = loadConfig(process.env);
const db = createDatabase(config.databaseUrl, { max: 1, queryTimeoutMs: null });
try {
  if (direction === 'up') await migrateToLatest(db);
  else if (direction === 'down') await migrateDown(db);
  else throw new Error(`usage: migrate [up|down], got ${direction}`);
  console.log(`migrate ${direction}: done`);
} finally {
  await db.destroy();
}
