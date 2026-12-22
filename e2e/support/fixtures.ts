import { test as base, expect } from '@playwright/test';
import { createCustomer, type Customer } from './api';
import { releaseCustomer } from './db';

interface Fixtures {
  /** Creates a verified customer through the API; everything they hold is released after the test. */
  newCustomer: (tag?: string, fullName?: string) => Promise<Customer>;
  /** Registers an email created through the UI for the same clean-up. */
  track: (email: string) => void;
}

export const test = base.extend<Fixtures & { cleanup: string[] }>({
  cleanup: async ({}, use) => {
    const emails: string[] = [];
    await use(emails);
    for (const email of emails) await releaseCustomer(email);
  },
  newCustomer: async ({ cleanup }, use) => {
    await use(async (tag, fullName) => {
      const customer = await createCustomer(tag, fullName);
      cleanup.push(customer.email);
      return customer;
    });
  },
  track: async ({ cleanup }, use) => {
    await use((email) => void cleanup.push(email));
  },
});

export { expect };
