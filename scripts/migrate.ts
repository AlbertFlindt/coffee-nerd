// Applies the migrations without starting the server, the way the server does when it starts
// (openDatabase: the same connection settings, view and one-time fixes).
// Usage: npm run db:migrate   (uses DATABASE_PATH, default ./data/coffee-nerd.db)
import { openDatabase } from '../src/lib/server/db/client';
import { DEFAULT_DATABASE_PATH } from '../src/lib/server/db/paths';

const path = process.env.DATABASE_PATH || DEFAULT_DATABASE_PATH;
openDatabase(path).$client.close();
console.log(`Migrated ${path}.`);
