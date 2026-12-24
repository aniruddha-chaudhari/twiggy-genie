// Applies migrations, then loads the dataset. Safe to run again.
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { connect } from '../src/db/client.js';
import { seed } from '../src/db/seed.js';

const { db, pool, close } = connect();
await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
console.log('Seeded', await seed(db));
await close();
