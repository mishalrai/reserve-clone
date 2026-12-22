import { RequestMethod, Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { BookingStatus, PaymentMethod, Prisma, ServiceType } from '@prisma/client';
import request from 'supertest';
import { MANAGE_CONTROLLERS, ManageModule } from '../src/admin/manage.module';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { GoogleVerifier } from '../src/auth/google.verifier';
import { ACCESS_KEY, AccessRule } from '../src/common/decorators';
import { ContentAdminController, ContentController } from '../src/content/content.controller';
import { ContentModule } from '../src/content/content.module';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { FakeGoogle, TestApp } from './helpers';

export const API = '/api/v1';
export const ADMIN = `${API}/admin`;

/** The application as it will be once ManageModule and ContentModule are listed in AppModule. */
export async function createManageApp(): Promise<TestApp> {
  const google = new FakeGoogle();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule, ManageModule, ContentModule] })
    .overrideProvider(GoogleVerifier)
    .useValue(google)
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return {
    app,
    http: request(app.getHttpServer()),
    prisma: app.get(PrismaService),
    jobs: app.get(JobsService),
    google,
    close: () => app.close(),
  };
}

export interface DeclaredRoute {
  method: string;
  /** Path under /api/v1, with every parameter replaced by `x`. */
  path: string;
  rule: AccessRule | undefined;
}

/** Every route the given controllers declare, read from the same metadata Nest routes by. */
export function declaredRoutes(controllers: Type<unknown>[]): DeclaredRoute[] {
  const out: DeclaredRoute[] = [];
  for (const controller of controllers) {
    const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
    for (const name of Object.getOwnPropertyNames(controller.prototype)) {
      const handler = controller.prototype[name];
      if (name === 'constructor' || typeof handler !== 'function') continue;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
      if (method === undefined) continue;
      const sub = String(Reflect.getMetadata(PATH_METADATA, handler) ?? '');
      const path = [base, sub].filter((p) => p && p !== '/').join('/').replace(/:[A-Za-z]+/g, 'x');
      out.push({ method: RequestMethod[method], path: `/${path}`, rule: Reflect.getMetadata(ACCESS_KEY, handler) ?? Reflect.getMetadata(ACCESS_KEY, controller) });
    }
  }
  return out;
}

export const ADMIN_CONTROLLERS: Type<unknown>[] = [...MANAGE_CONTROLLERS, ContentAdminController];
export const PUBLIC_CONTENT_CONTROLLERS: Type<unknown>[] = [ContentController];

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

let seq = 0;

/** A booking row written directly, for reports and counts. */
export function makeBooking(
  t: TestApp,
  data: { userId: string; vehicleId: string; pickupLocationId: string; destinationLocationId?: string; status?: BookingStatus; totalPaisa?: number; createdAt?: Date; serviceType?: ServiceType; paymentMethod?: PaymentMethod } & Partial<Prisma.BookingUncheckedCreateInput>,
) {
  const pickupAt = data.pickupAt ?? new Date(Date.now() + 86_400_000);
  return t.prisma.booking.create({
    data: {
      reference: `SW-T${(++seq).toString().padStart(9, '0')}`,
      serviceType: 'ONE_WAY',
      status: 'CONFIRMED',
      pickupAt,
      endAt: new Date(new Date(pickupAt).getTime() + 6 * 3_600_000),
      transportPaisa: data.totalPaisa ?? 1_000_000,
      totalPaisa: 1_000_000,
      quote: {},
      ...data,
    },
  });
}

export function makePayment(t: TestApp, data: { bookingId: string; userId: string; amountPaisa: number; method?: PaymentMethod; status?: 'SUCCEEDED' | 'FAILED' | 'INITIATED'; verifiedAt?: Date }) {
  const id = ++seq;
  return t.prisma.payment.create({
    data: { method: 'CONNECT_IPS', status: 'SUCCEEDED', txnId: `txn-${id}-${Date.now()}`, idempotencyKey: `idem-${id}-${Date.now()}`, verifiedAt: new Date(), ...data },
  });
}

/** Splits CSV text into rows of cells, honouring quotes, so tests assert on cells and not on raw text. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
