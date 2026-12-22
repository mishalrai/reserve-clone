import { Role } from '@prisma/client';

/** Every staff capability. Customers have none of these; their access is by ownership. */
export const PERMISSIONS = [
  'dashboard.view',
  'users.view',
  'users.manage',
  'users.roles',
  'verification.review',
  'suppliers.manage',
  'drivers.manage',
  'vehicles.view',
  'vehicles.manage',
  'catalog.manage',
  'pricing.manage',
  'bookings.view',
  'bookings.manage',
  'payments.view',
  'payments.record',
  'payments.reconcile',
  'refunds.view',
  'refunds.decide',
  'promotions.manage',
  'content.manage',
  'reports.view',
  'audit.view',
  'settings.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL: Permission[] = [...PERMISSIONS];
const without = (...remove: Permission[]) => ALL.filter((p) => !remove.includes(p));

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  SUPER_ADMIN: ALL,
  // Admins run the business but cannot grant roles or change system settings.
  ADMIN: without('users.roles', 'settings.manage'),
  OPERATIONS_MANAGER: [
    'dashboard.view',
    'users.view',
    'verification.review',
    'suppliers.manage',
    'drivers.manage',
    'vehicles.view',
    'vehicles.manage',
    'catalog.manage',
    'pricing.manage',
    'bookings.view',
    'bookings.manage',
    'payments.view',
    'payments.record',
    'refunds.view',
    'reports.view',
  ],
  // Finance sees and settles money but cannot change bookings, vehicles or prices.
  FINANCE_MANAGER: [
    'dashboard.view',
    'users.view',
    'bookings.view',
    'payments.view',
    'payments.record',
    'payments.reconcile',
    'refunds.view',
    'refunds.decide',
    'promotions.manage',
    'reports.view',
  ],
  SUPPORT_AGENT: ['dashboard.view', 'users.view', 'vehicles.view', 'bookings.view', 'payments.view', 'refunds.view'],
  CUSTOMER: [],
};

export const STAFF_ROLES: Role[] = ['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER', 'SUPPORT_AGENT'];

export const isStaff = (role: Role): boolean => STAFF_ROLES.includes(role);

export const can = (role: Role, permission: Permission): boolean => ROLE_PERMISSIONS[role].includes(permission);
