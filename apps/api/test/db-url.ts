import { userInfo } from 'os';

/** Local default: the current OS user over the local socket-less TCP port, as Homebrew/Postgres.app set up. */
export const testDatabaseUrl = (): string =>
  process.env.TEST_DATABASE_URL ?? `postgresql://${userInfo().username}@localhost:5432/sawari_test?schema=public`;
