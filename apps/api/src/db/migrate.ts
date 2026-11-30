import { loadConfig } from '../config.js';
import { runMigrations } from './migrator.js';

const applied = await runMigrations(loadConfig().DATABASE_URL);
console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date');
