'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog, DataTable, ErrorBox, FormDialog, PageHeader, Panel, useFields } from '@/components/admin/kit';
import { isStaffRole, Require, ROLE_LABEL, useAdmin } from '@/components/admin/session';
import type { AdminUser, AdminUserDetail } from '@/components/admin/types';
import { dateOnly, titleCase } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/field';
import { Badge, PageLoading, Row } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { STATUS_LABEL } from '@/lib/booking';
import { useQuery } from '@/lib/hooks';
import { formatDateTime } from '@/lib/time';
import type { BookingStatus } from '@/lib/types';

type Action = 'suspend' | 'reactivate' | 'role' | 'mfa-reset' | 'invite';

function RoleDialog({ user, onDone, onClose }: { user: AdminUserDetail; onDone: (u: AdminUser) => void; onClose: () => void }) {
  const f = useFields({ role: user.role });
  const submit = async () => {
    if (!f.validate({ role: (v) => (v === user.role ? 'Choose a different role' : null) })) return false;
    onDone(await api<AdminUser>(`/admin/users/${user.id}/role`, { method: 'PATCH', body: { role: f.v.role } }));
  };
  return (
    <FormDialog title={`Change the role of ${user.fullName}`} submitLabel="Change role" danger onSubmit={submit} onClose={onClose} testId="user-role">
      <p className="text-sm text-secondary">They are signed out everywhere and must sign in again under the new role.</p>
      <Select label="Role" {...f.text('role')} data-testid="user-role-select">
        {Object.entries(ROLE_LABEL).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
    </FormDialog>
  );
}

function Detail({ id }: { id: string }) {
  const { can, me } = useAdmin();
  const toast = useToast();
  const q = useQuery(`admin:user:${id}`, (signal) => api<AdminUserDetail>(`/admin/users/${id}`, { signal }));
  const [action, setAction] = useState<Action | null>(null);
  const u = q.data;
  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} title="This user could not be loaded" />;
  if (!u) return <PageLoading label="Loading user…" />;

  const staff = isStaffRole(u.role);
  const self = u.id === me.id;
  const roles = can('users.roles');
  // Staff accounts are managed only by those who may grant roles (the API enforces the same).
  const manage = can('users.manage') && (!staff || roles);
  const live = u.status !== 'DELETED';
  const done = (message: string) => {
    toast(message, 'success');
    q.reload();
  };
  const buttons = [
    { action: 'suspend' as const, label: 'Suspend', show: live && manage && !self && u.status === 'ACTIVE', danger: true },
    { action: 'reactivate' as const, label: 'Reactivate', show: live && manage && u.status === 'SUSPENDED' },
    { action: 'role' as const, label: 'Change role', show: live && roles && !self },
    { action: 'mfa-reset' as const, label: 'Reset second factor', show: live && roles && staff && !self },
    // Offered until the person has used an invitation to choose their password.
    { action: 'invite' as const, label: 'Re-send invitation', show: roles && staff && !self && u.status === 'ACTIVE' && !u.emailVerifiedAt },
  ].filter((b) => b.show);
  const simple = {
    suspend: { title: `Suspend ${u.fullName}?`, body: 'They are signed out everywhere and cannot sign in until reactivated.', label: 'Suspend', path: 'suspend', done: 'Account suspended.', danger: true },
    reactivate: { title: `Reactivate ${u.fullName}?`, body: 'They will be able to sign in again.', label: 'Reactivate', path: 'reactivate', done: 'Account reactivated.', danger: false },
    invite: { title: `Send ${u.fullName} a new invitation?`, body: `A new single-use link goes to ${u.email}. Any earlier invitation stops working.`, label: 'Send invitation', path: 'invite', done: 'Invitation sent.', danger: false },
    'mfa-reset': { title: `Reset the second factor of ${u.fullName}?`, body: 'Their authenticator and recovery codes stop working and they are signed out. They set up a new one at their next sign-in.', label: 'Reset second factor', path: 'mfa-reset', done: 'Second factor reset.', danger: true },
  };
  const confirm = action && action !== 'role' ? simple[action] : null;

  return (
    <div className="flex flex-col gap-5" data-testid="user-detail">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-lg font-extrabold">{u.fullName}</span>
        <Badge tone={u.status === 'ACTIVE' ? 'green' : u.status === 'SUSPENDED' ? 'red' : 'neutral'}>
          <span data-testid="user-status">{titleCase(u.status)}</span>
        </Badge>
        <Badge tone="blue">
          <span data-testid="user-role-value">{ROLE_LABEL[u.role] ?? u.role}</span>
        </Badge>
        {self && <Badge>This is you</Badge>}
      </div>

      {buttons.length > 0 && (
        <Panel title="Actions" testId="user-actions">
          <div className="flex flex-wrap gap-2">
            {buttons.map((b) => (
              <Button key={b.action} size="sm" variant={b.danger ? 'danger' : 'outline'} onClick={() => setAction(b.action)} data-testid={`user-${b.action}`}>
                {b.label}
              </Button>
            ))}
          </div>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Account">
          <dl>
            <Row label="Email">
              <span className="break-all">{u.email}</span> {u.verification.emailVerified ? '(verified)' : '(not verified)'}
            </Row>
            <Row label="Phone">{u.phone ? `${u.phone} ${u.verification.phoneVerified ? '(verified)' : '(not verified)'}` : '—'}</Row>
            <Row label="Joined">{formatDateTime(u.createdAt)}</Row>
            {staff && <Row label="Invitation"><span data-testid="user-invite-state">{u.emailVerifiedAt ? 'Accepted' : 'Not accepted yet'}</span></Row>}
            <Row label="Second factor">{u.mfaEnabled ? 'Set up' : staff ? 'Not set up yet' : 'Not used'}</Row>
            <Row label="Active sessions">{u.activeSessions}</Row>
            {u.lockedUntil && <Row label="Sign-in locked until">{formatDateTime(u.lockedUntil)}</Row>}
            <Row label="Marketing emails">{u.marketingOptIn ? 'Opted in' : 'No'}</Row>
          </dl>
        </Panel>
        <Panel title={`Bookings (${u.bookings.total})`}>
          {u.bookings.total === 0 ? (
            <p className="text-sm text-secondary">No bookings.</p>
          ) : (
            <dl>
              {Object.entries(u.bookings.byStatus).map(([status, count]) => (
                <Row key={status} label={STATUS_LABEL[status as BookingStatus] ?? status}>
                  {count}
                </Row>
              ))}
            </dl>
          )}
        </Panel>
      </div>

      <div>
        <h2 className="mb-3 text-base font-bold">Documents</h2>
        <DataTable
          caption="Documents"
          testId="user-documents"
          rows={u.verification.documents}
          rowKey={(d) => d.id}
          empty="No documents uploaded."
          minWidth={480}
          columns={[
            { header: 'Uploaded', cell: (d) => formatDateTime(d.createdAt), className: 'whitespace-nowrap' },
            { header: 'Type', cell: (d) => titleCase(d.type) },
            { header: 'Status', cell: (d) => <Badge tone={d.status === 'APPROVED' ? 'green' : d.status === 'REJECTED' ? 'red' : 'amber'}>{titleCase(d.status)}</Badge> },
            { header: 'Expiry', cell: (d) => dateOnly(d.expiresOn) || '—' },
          ]}
        />
      </div>

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          confirmLabel={confirm.label}
          danger={confirm.danger}
          testId={`user-${action}`}
          onClose={() => setAction(null)}
          onConfirm={async () => {
            await api(`/admin/users/${u.id}/${confirm.path}`, { method: 'POST' });
            done(confirm.done);
          }}
        >
          {confirm.body}
        </ConfirmDialog>
      )}
      {action === 'role' && <RoleDialog user={u} onDone={() => done('Role changed.')} onClose={() => setAction(null)} />}
    </div>
  );
}

export default function UserPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <>
      <PageHeader title="User" back={{ href: '/admin/users', label: 'All users' }} />
      <Require permission="users.view">
        <Detail id={id} />
      </Require>
    </>
  );
}
