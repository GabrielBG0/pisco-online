/** Grants the admin role: npm run admin <username> [--remove]. Uses the same DB_PATH as the server. */
import path from 'node:path';
import { AuthService } from '../server/auth';

const args = process.argv.slice(2);
const remove = args.includes('--remove');
const username = args.find((a) => !a.startsWith('--'));
if (!username) {
  console.error('Usage: npm run admin <username> [--remove]');
  process.exit(1);
}
const auth = new AuthService({ dbPath: process.env.DB_PATH ?? path.resolve('data/pisco.db') });
const found = auth.setAdmin(username, !remove);
auth.close();
console.log(found ? `${username} is ${remove ? 'no longer' : 'now'} an admin.` : `No user named ${username}.`);
process.exit(found ? 0 : 1);
