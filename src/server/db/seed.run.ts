import { loadConfig } from '../config';
import { hashPassword } from '../password';
import { createDb } from './database';
import { SEED_PASSWORD, seed } from './seed';

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_PATH, config.MIGRATIONS_DIR);

void hashPassword(SEED_PASSWORD).then((passwordHash) => {
  console.log(
    seed(db, passwordHash) ? 'Seed applied.' : 'Database already has data; nothing to do.',
  );
  close();
});
