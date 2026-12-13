/** Prints new single use invite codes: npm run invite [count]. Uses the same DB_PATH as the server. */
import path from 'node:path';
import { AuthService } from '../server/auth';

const count = Math.min(50, Math.max(1, Number(process.argv[2] ?? 1) || 1));
const auth = new AuthService({ dbPath: process.env.DB_PATH ?? path.resolve('data/pisco.db') });
for (let i = 0; i < count; i++) console.log(auth.createInvite());
auth.close();
