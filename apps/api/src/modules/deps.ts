import type { Database } from '../db/database.js';
import type { registerSession } from '../http/session.js';

export interface Deps {
  db: Database;
  session: ReturnType<typeof registerSession>;
  /** Max sign-in/sign-up attempts per IP per minute. */
  authRateLimit: number;
}
