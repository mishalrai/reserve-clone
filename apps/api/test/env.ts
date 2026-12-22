import { testDatabaseUrl } from './db-url';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testDatabaseUrl();
process.env.JWT_ACCESS_SECRET = 'test-access-secret-test-access-secret-0123456789';
process.env.DATA_ENCRYPTION_KEY = 'test-data-key-test-data-key-0123456789abcdef';
process.env.WEB_ORIGIN = 'http://localhost:3000';
process.env.WORKER_ENABLED = 'false';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.EMAIL_DRIVER = 'log';
process.env.SMS_DRIVER = 'log';
process.env.STORAGE_DRIVER = 'local';
process.env.STORAGE_LOCAL_DIR = './storage-test';
process.env.PAYMENT_SIMULATOR = 'true';
process.env.GOOGLE_CLIENT_ID = 'test-client-id';
