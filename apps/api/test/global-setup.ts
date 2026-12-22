import { execSync } from 'child_process';
import { testDatabaseUrl } from './db-url';

export default function globalSetup(): void {
  const url = testDatabaseUrl();
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
}
