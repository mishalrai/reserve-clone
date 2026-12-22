import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ReviewStatus, VehicleDocument, VehicleStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { fileUrl } from '../catalog/views';
import { AuthUser } from '../common/decorators';
import { isExclusionViolation } from '../common/errors.filter';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

const slugify = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';

const vehicleInclude = {
  supplier: { select: { id: true, name: true } },
  vehicleType: { select: { id: true, name: true } },
  images: { orderBy: { sortOrder: 'asc' } },
  routeFares: { include: { route: { include: { fromCity: { select: { name: true } }, toCity: { select: { name: true } } } } } },
} satisfies Prisma.VehicleInclude;

type AdminVehicle = Prisma.VehicleGetPayload<{ include: typeof vehicleInclude }>;

const MAX_IMAGES = 8;

/** The paperwork kept for a vehicle. The column is free text; this list is what the API accepts. */
export const VEHICLE_DOCUMENT_TYPES = ['BLUEBOOK', 'INSURANCE', 'PERMIT', 'OTHER'] as const;
export type VehicleDocumentType = (typeof VEHICLE_DOCUMENT_TYPES)[number];
/** Storage purpose of vehicle paperwork. The file endpoint serves these only to staff who may see vehicles. */
export const VEHICLE_DOCUMENT_PURPOSE = 'vehicledoc';
const MAX_PENDING_DOCUMENTS = 10;

const conflict = (code: string, message: string) => new ConflictException({ statusCode: 409, code, message });
/** Refused because the same person would be both submitting and checking the paperwork. */
const ownWork = (message: string) => new ForbiddenException({ statusCode: 403, code: 'SEPARATION_OF_DUTIES', message });

@Injectable()
export class FleetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── suppliers ─────────────

  async suppliers() {
    const rows = await this.prisma.supplier.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { vehicles: true, drivers: true } } } });
    return rows.map(({ logoFileId, ...s }) => ({ ...s, logo: fileUrl(logoFileId) }));
  }

  async createSupplier(actor: AuthUser, data: { name: string; phone?: string; email?: string }) {
    const supplier = await this.prisma.supplier.create({ data: { ...data, slug: `${slugify(data.name)}-${Date.now().toString(36)}` } });
    await this.audit.log({ actor, action: 'supplier.created', targetType: 'Supplier', targetId: supplier.id, meta: { name: data.name } });
    return supplier;
  }

  async updateSupplier(actor: AuthUser, id: string, data: { name?: string; phone?: string | null; email?: string | null; isActive?: boolean }) {
    const supplier = await this.prisma.supplier.update({ where: { id }, data });
    await this.audit.log({ actor, action: 'supplier.updated', targetType: 'Supplier', targetId: id, meta: data });
    return supplier;
  }

  async setSupplierLogo(actor: AuthUser, id: string, file: Buffer) {
    const supplier = await this.prisma.supplier.findUnique({ where: { id } });
    if (!supplier) throw new NotFoundException('Supplier not found');
    const stored = await this.storage.save(file, { ownerUserId: actor.id, purpose: 'logo', visibility: 'PUBLIC', imagesOnly: true });
    await this.prisma.supplier.update({ where: { id }, data: { logoFileId: stored.id } });
    if (supplier.logoFileId) await this.storage.remove(supplier.logoFileId);
    await this.audit.log({ actor, action: 'supplier.logo_changed', targetType: 'Supplier', targetId: id });
    return { logo: fileUrl(stored.id) };
  }

  // ───────────── drivers ─────────────

  drivers(q: { search?: string; take: number; skip: number }) {
    const where: Prisma.DriverWhereInput = q.search
      ? { OR: [{ fullName: { contains: q.search, mode: 'insensitive' } }, { phone: { contains: q.search } }, { licenseNumber: { contains: q.search, mode: 'insensitive' } }] }
      : {};
    return this.prisma.$transaction([
      this.prisma.driver.findMany({ where, include: { supplier: { select: { id: true, name: true } } }, orderBy: { fullName: 'asc' }, take: q.take, skip: q.skip }),
      this.prisma.driver.count({ where }),
    ]);
  }

  async createDriver(actor: AuthUser, data: { fullName: string; phone: string; licenseNumber: string; licenseExpiresOn?: Date; supplierId?: string }) {
    const driver = await this.prisma.driver.create({ data });
    await this.audit.log({ actor, action: 'driver.created', targetType: 'Driver', targetId: driver.id });
    return driver;
  }

  async updateDriver(actor: AuthUser, id: string, data: { fullName?: string; phone?: string; licenseNumber?: string; licenseExpiresOn?: Date | null; supplierId?: string | null; status?: 'ACTIVE' | 'INACTIVE' }) {
    if (data.supplierId && !(await this.prisma.supplier.findUnique({ where: { id: data.supplierId } }))) throw new BadRequestException('Unknown supplier');
    const driver = await this.prisma.driver.update({ where: { id }, data });
    // Only what the request actually sent; a field sent as null (cleared) counts, one left out does not.
    const fields = Object.entries(data).filter(([, v]) => v !== undefined).map(([k]) => k);
    await this.audit.log({ actor, action: 'driver.updated', targetType: 'Driver', targetId: id, meta: { fields } });
    return driver;
  }

  // ───────────── vehicles ─────────────

  private view(v: AdminVehicle) {
    const { images, routeFares, ...rest } = v;
    return {
      ...rest,
      images: images.map((i) => ({ id: i.id, url: fileUrl(i.fileId), sortOrder: i.sortOrder })),
      routeFares: routeFares.map((f) => ({ routeId: f.routeId, from: f.route.fromCity.name, to: f.route.toCity.name, oneWayPaisa: f.oneWayPaisa, roundTripPaisa: f.roundTripPaisa, extraDayPaisa: f.extraDayPaisa })),
    };
  }

  async vehicles(q: { search?: string; status?: VehicleStatus; supplierId?: string; vehicleTypeId?: string; take: number; skip: number }) {
    const where: Prisma.VehicleWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.vehicleTypeId ? { vehicleTypeId: q.vehicleTypeId } : {}),
      ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { plateNumber: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.vehicle.findMany({ where, include: vehicleInclude, orderBy: { createdAt: 'desc' }, take: q.take, skip: q.skip }),
      this.prisma.vehicle.count({ where }),
    ]);
    return { items: rows.map((v) => this.view(v)), total };
  }

  async vehicle(id: string) {
    const v = await this.prisma.vehicle.findUnique({ where: { id }, include: vehicleInclude });
    if (!v) throw new NotFoundException('Vehicle not found');
    return this.view(v);
  }

  private async checkVehicle(data: { vehicleTypeId?: string; baseCityId?: string; supplierId?: string; selfDrive?: boolean; selfDriveDailyPaisa?: number | null; withDriver?: boolean }) {
    if (data.baseCityId) {
      const city = await this.prisma.location.findUnique({ where: { id: data.baseCityId } });
      if (!city || city.type !== 'CITY') throw new BadRequestException('Base location must be a city');
    }
    if (data.vehicleTypeId && !(await this.prisma.vehicleType.findUnique({ where: { id: data.vehicleTypeId } }))) throw new BadRequestException('Unknown vehicle category');
    if (data.supplierId && !(await this.prisma.supplier.findUnique({ where: { id: data.supplierId } }))) throw new BadRequestException('Unknown supplier');
  }

  async createVehicle(actor: AuthUser, data: Omit<Prisma.VehicleUncheckedCreateInput, 'id' | 'status'>) {
    await this.checkVehicle(data);
    if (data.selfDrive && !data.selfDriveDailyPaisa) throw new BadRequestException('Self-drive vehicles need a daily rate');
    if (!data.selfDrive && data.withDriver === false) throw new BadRequestException('A vehicle must be offered with a driver, for self-drive, or both');
    // New vehicles start unlisted; making one bookable is a separate, deliberate step.
    const v = await this.prisma.vehicle.create({ data: { ...data, status: 'INACTIVE' }, include: vehicleInclude });
    await this.audit.log({ actor, action: 'vehicle.created', targetType: 'Vehicle', targetId: v.id, meta: { plate: v.plateNumber, selfDriveDailyPaisa: v.selfDriveDailyPaisa, discountBps: v.discountBps } });
    return this.view(v);
  }

  async updateVehicle(actor: AuthUser, id: string, data: Prisma.VehicleUncheckedUpdateInput & { status?: VehicleStatus }) {
    const current = await this.prisma.vehicle.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Vehicle not found');
    await this.checkVehicle(data as any);
    // Fields the request left out arrive as undefined and must not mask the stored values.
    const given = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    const next = { ...current, ...given } as typeof current;
    if (next.selfDrive && !next.selfDriveDailyPaisa) throw new BadRequestException('Self-drive vehicles need a daily rate');
    if (!next.selfDrive && !next.withDriver) throw new BadRequestException('A vehicle must be offered with a driver, for self-drive, or both');
    const v = await this.prisma.vehicle.update({ where: { id }, data, include: vehicleInclude });
    await this.audit.log({ actor, action: 'vehicle.updated', targetType: 'Vehicle', targetId: id, meta: { fields: Object.keys(given), status: data.status, selfDriveDailyPaisa: given.selfDriveDailyPaisa as number | null | undefined, discountBps: given.discountBps as number | undefined } });
    return this.view(v);
  }

  async addImage(actor: AuthUser, vehicleId: string, file: Buffer) {
    const count = await this.prisma.vehicleImage.count({ where: { vehicleId } });
    if (!(await this.prisma.vehicle.findUnique({ where: { id: vehicleId } }))) throw new NotFoundException('Vehicle not found');
    if (count >= MAX_IMAGES) throw new ConflictException(`A vehicle can have at most ${MAX_IMAGES} photos`);
    const stored = await this.storage.save(file, { ownerUserId: actor.id, purpose: 'vehicle', visibility: 'PUBLIC', imagesOnly: true });
    const image = await this.prisma.vehicleImage.create({ data: { vehicleId, fileId: stored.id, sortOrder: count } });
    await this.audit.log({ actor, action: 'vehicle.image_added', targetType: 'Vehicle', targetId: vehicleId });
    return { id: image.id, url: fileUrl(stored.id), sortOrder: image.sortOrder };
  }

  async removeImage(actor: AuthUser, vehicleId: string, imageId: string): Promise<void> {
    const image = await this.prisma.vehicleImage.findFirst({ where: { id: imageId, vehicleId } });
    if (!image) throw new NotFoundException('Photo not found');
    await this.prisma.vehicleImage.delete({ where: { id: imageId } });
    await this.storage.remove(image.fileId);
    await this.audit.log({ actor, action: 'vehicle.image_removed', targetType: 'Vehicle', targetId: vehicleId });
  }

  // ───────────── vehicle paperwork ─────────────

  private documentView(d: VehicleDocument) {
    return { id: d.id, vehicleId: d.vehicleId, type: d.type, status: d.status, expiresOn: d.expiresOn, reviewNote: d.reviewNote, reviewedAt: d.reviewedAt, createdAt: d.createdAt, file: `/api/v1/files/${d.fileId}` };
  }

  async vehicleDocuments(vehicleId: string) {
    if (!(await this.prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } }))) throw new NotFoundException('Vehicle not found');
    const rows = await this.prisma.vehicleDocument.findMany({ where: { vehicleId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    return rows.map((d) => this.documentView(d));
  }

  /** Stores the file privately and queues the document for review. */
  async addVehicleDocument(actor: AuthUser, vehicleId: string, file: Buffer, input: { type: VehicleDocumentType; expiresOn?: Date }) {
    if (!(await this.prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } }))) throw new NotFoundException('Vehicle not found');
    if (input.expiresOn && input.expiresOn <= new Date()) throw new BadRequestException('This document has expired');
    const stored = await this.storage.save(file, { ownerUserId: actor.id, purpose: VEHICLE_DOCUMENT_PURPOSE, visibility: 'PRIVATE' });
    try {
      const doc = await this.prisma.$transaction(async (tx) => {
        // Same per-vehicle lock as availability blocks, so the pending limit holds under parallel uploads.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'vehicle:' + vehicleId}))::text`;
        const open = await tx.vehicleDocument.count({ where: { vehicleId, status: 'PENDING' } });
        if (open >= MAX_PENDING_DOCUMENTS) throw conflict('TOO_MANY_PENDING', 'This vehicle already has documents waiting for review');
        const created = await tx.vehicleDocument.create({ data: { vehicleId, type: input.type, fileId: stored.id, expiresOn: input.expiresOn, uploadedById: actor.id } });
        await this.audit.log({ actor, action: 'vehicle.document_added', targetType: 'VehicleDocument', targetId: created.id, meta: { vehicleId, type: input.type, expiresOn: input.expiresOn?.toISOString() ?? null } }, tx);
        return created;
      });
      return this.documentView(doc);
    } catch (e) {
      await this.storage.remove(stored.id);
      throw e;
    }
  }

  async vehicleDocumentQueue(q: { status?: ReviewStatus; take: number; skip: number }) {
    const where: Prisma.VehicleDocumentWhereInput = { status: q.status ?? 'PENDING' };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.vehicleDocument.findMany({
        where,
        include: { vehicle: { select: { id: true, name: true, plateNumber: true, supplier: { select: { id: true, name: true } } } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: q.take,
        skip: q.skip,
      }),
      this.prisma.vehicleDocument.count({ where }),
    ]);
    return { items: rows.map(({ vehicle, ...d }) => ({ ...this.documentView(d), vehicle })), total };
  }

  /**
   * One decision per document. A rejection must say why, so whoever uploads the replacement knows
   * what was wrong. Whoever uploaded a document cannot approve it (they may reject it, which
   * only withdraws their own upload).
   */
  async reviewVehicleDocument(actor: AuthUser, id: string, approve: boolean, note?: string) {
    if (!approve && !note) throw new BadRequestException('Say why the document is not accepted');
    const pending = await this.prisma.vehicleDocument.findUnique({ where: { id } });
    if (!pending) throw new NotFoundException('Document not found');
    if (pending.status !== 'PENDING') throw conflict('INVALID_STATE', 'This document is not waiting for review');
    const own = ownWork('A document you uploaded must be approved by someone else');
    if (approve && pending.uploadedById === actor.id) throw own;
    if (approve && pending.expiresOn && pending.expiresOn <= new Date()) throw new BadRequestException('This document has expired');
    const doc = await this.prisma.$transaction(async (tx) => {
      // The conditions are repeated in the write itself, so the decision is atomic with the checks
      // above: two reviewers cannot both decide, and an uploader can never approve their own file.
      const res = await tx.vehicleDocument.updateMany({
        where: { id, status: 'PENDING', ...(approve ? { OR: [{ uploadedById: null }, { uploadedById: { not: actor.id } }] } : {}) },
        data: { status: approve ? 'APPROVED' : 'REJECTED', reviewedById: actor.id, reviewNote: note ?? null, reviewedAt: new Date() },
      });
      if (res.count === 0) throw conflict('INVALID_STATE', 'This document is not waiting for review');
      await this.audit.log({ actor, action: approve ? 'vehicle.document_approved' : 'vehicle.document_rejected', targetType: 'VehicleDocument', targetId: id, meta: { vehicleId: pending.vehicleId, type: pending.type, note: note ?? null } }, tx);
      return tx.vehicleDocument.findUniqueOrThrow({ where: { id } });
    });
    return this.documentView(doc);
  }

  async setRouteFare(actor: AuthUser, vehicleId: string, routeId: string, fare: { oneWayPaisa: number; roundTripPaisa: number; extraDayPaisa: number } | null) {
    if (!(await this.prisma.vehicle.findUnique({ where: { id: vehicleId } }))) throw new NotFoundException('Vehicle not found');
    if (fare === null) {
      await this.prisma.vehicleRouteFare.deleteMany({ where: { vehicleId, routeId } });
    } else {
      if (!(await this.prisma.route.findUnique({ where: { id: routeId } }))) throw new NotFoundException('Route not found');
      await this.prisma.vehicleRouteFare.upsert({ where: { vehicleId_routeId: { vehicleId, routeId } }, create: { vehicleId, routeId, ...fare }, update: fare });
    }
    await this.audit.log({ actor, action: 'vehicle.fare_changed', targetType: 'Vehicle', targetId: vehicleId, meta: { routeId, fare } });
    return this.vehicle(vehicleId);
  }

  // ───────────── availability ─────────────

  /** What is taking the vehicle out of availability in a period: bookings and manual blocks. */
  async calendar(vehicleId: string, from: Date, to: Date) {
    const rows = await this.prisma.vehicleAllocation.findMany({
      where: { vehicleId, active: true, startsAt: { lt: to }, endsAt: { gt: from }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      include: { booking: { select: { id: true, reference: true, status: true } } },
      orderBy: { startsAt: 'asc' },
    });
    return rows.map((a) => ({ id: a.id, kind: a.kind, startsAt: a.startsAt, endsAt: a.endsAt, reason: a.reason, booking: a.booking }));
  }

  /** Takes a vehicle off sale for a period (maintenance, private use). Refused if it clashes with a booking. */
  async addBlock(actor: AuthUser, vehicleId: string, data: { startsAt: Date; endsAt: Date; reason: string }) {
    if (!(await this.prisma.vehicle.findUnique({ where: { id: vehicleId } }))) throw new NotFoundException('Vehicle not found');
    if (data.endsAt <= data.startsAt) throw new BadRequestException('The block must end after it starts');
    if (data.endsAt <= new Date()) throw new BadRequestException('The block is entirely in the past');
    try {
      const block = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'vehicle:' + vehicleId}))::text`;
        // Holds that have already run out should not stand in the way of a block.
        await tx.vehicleAllocation.updateMany({ where: { vehicleId, active: true, kind: 'BOOKING', expiresAt: { lte: new Date() }, booking: { status: 'HELD' } }, data: { active: false } });
        return tx.vehicleAllocation.create({ data: { vehicleId, kind: 'BLOCK', ...data } });
      });
      await this.audit.log({ actor, action: 'vehicle.block_added', targetType: 'Vehicle', targetId: vehicleId, meta: { startsAt: data.startsAt.toISOString(), endsAt: data.endsAt.toISOString(), reason: data.reason } });
      return block;
    } catch (e) {
      if (isExclusionViolation(e)) throw new ConflictException({ statusCode: 409, code: 'UNAVAILABLE', message: 'This period overlaps a booking or another block' });
      throw e;
    }
  }

  async removeBlock(actor: AuthUser, vehicleId: string, blockId: string): Promise<void> {
    const res = await this.prisma.vehicleAllocation.updateMany({ where: { id: blockId, vehicleId, kind: 'BLOCK', active: true }, data: { active: false } });
    if (res.count === 0) throw new NotFoundException('Block not found');
    await this.audit.log({ actor, action: 'vehicle.block_removed', targetType: 'Vehicle', targetId: vehicleId, meta: { blockId } });
  }
}
