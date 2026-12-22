'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { Me } from '@/lib/types';
import { Alert } from '@/components/ui/misc';

export type StaffRole = 'SUPER_ADMIN' | 'ADMIN' | 'OPERATIONS_MANAGER' | 'FINANCE_MANAGER' | 'SUPPORT_AGENT';
export const STAFF_ROLES: StaffRole[] = ['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER', 'SUPPORT_AGENT'];
export const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: 'Super admin',
  ADMIN: 'Admin',
  OPERATIONS_MANAGER: 'Operations manager',
  FINANCE_MANAGER: 'Finance manager',
  SUPPORT_AGENT: 'Support agent',
  CUSTOMER: 'Customer',
};

/** `/auth/me` as the API answers it: the shared `Me` plus the role's permissions. */
export interface AdminMe extends Me {
  permissions?: string[];
}

export const isStaffRole = (role: string | undefined): boolean => STAFF_ROLES.includes(role as StaffRole);

interface AdminSession {
  me: AdminMe;
  can: (...permissions: string[]) => boolean;
}

const AdminContext = createContext<AdminSession | null>(null);

export function AdminSessionProvider({ me, children }: { me: AdminMe; children: ReactNode }) {
  const granted = new Set(me.permissions ?? []);
  const can = (...permissions: string[]) => permissions.every((p) => granted.has(p));
  return <AdminContext.Provider value={{ me, can }}>{children}</AdminContext.Provider>;
}

export function useAdmin(): AdminSession {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('useAdmin must be used inside the admin shell');
  return ctx;
}

/**
 * Renders a section only for roles that hold the permission. Nothing inside is mounted
 * otherwise, so no request is made that the server would refuse anyway.
 */
export function Require({ permission, children }: { permission: string; children: ReactNode }) {
  const { can } = useAdmin();
  if (!can(permission)) {
    return (
      <Alert tone="warn" title="You do not have access to this section" testId="admin-forbidden">
        Your role does not include it. Ask a super admin if you need it.
      </Alert>
    );
  }
  return <>{children}</>;
}
