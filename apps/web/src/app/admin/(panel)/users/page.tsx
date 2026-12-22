'use client';

import Link from 'next/link';
import { useState } from 'react';
import { FilterSelect, FormDialog, PagedTable, PageHeader, SearchBox, Toolbar, useFields, usePaged } from '@/components/admin/kit';
import { Require, ROLE_LABEL, STAFF_ROLES, useAdmin } from '@/components/admin/session';
import type { AdminUser } from '@/components/admin/types';
import { email, length, titleCase } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/field';
import { Badge } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/time';

function StaffDialog({ onSaved, onClose }: { onSaved: (u: AdminUser) => void; onClose: () => void }) {
  const f = useFields({ email: '', fullName: '', role: 'SUPPORT_AGENT' });
  const submit = async () => {
    if (!f.validate({ email, fullName: length(2, 80, 'Name') })) return false;
    onSaved(await api<AdminUser>('/admin/users/staff', { method: 'POST', body: { email: f.v.email.trim().toLowerCase(), fullName: f.v.fullName.trim(), role: f.v.role } }));
  };
  return (
    <FormDialog title="Add a staff member" submitLabel="Create account" onSubmit={submit} onClose={onClose} testId="staff">
      <p className="text-sm text-secondary">They are emailed a single-use invitation to choose their own password (it expires after a few days and can be re-sent from their page), and set up a second factor the first time they sign in.</p>
      <Input label="Work email" type="email" {...f.text('email')} required maxLength={254} data-testid="staff-email" />
      <Input label="Full name" {...f.text('fullName')} required maxLength={80} data-testid="staff-name" />
      <Select label="Role" {...f.text('role')} data-testid="staff-role">
        {STAFF_ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </Select>
    </FormDialog>
  );
}

function Users() {
  const { can } = useAdmin();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const query = usePaged<AdminUser>('/admin/users', { search, kind, role, status });
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader title="Users">
        {can('users.roles') && (
          <Button size="sm" onClick={() => setCreating(true)} data-testid="staff-create">
            Add staff member
          </Button>
        )}
      </PageHeader>
      <Toolbar>
        <SearchBox label="Search" placeholder="Name, email or phone" onSearch={setSearch} maxLength={100} testId="users-search" />
        <FilterSelect label="Kind" value={kind} onChange={setKind} options={[{ value: 'customer', label: 'Customers' }, { value: 'staff', label: 'Staff' }]} testId="users-kind" />
        <FilterSelect label="Role" value={role} onChange={setRole} options={Object.entries(ROLE_LABEL).map(([value, label]) => ({ value, label }))} testId="users-role" />
        <FilterSelect label="Status" value={status} onChange={setStatus} options={['ACTIVE', 'SUSPENDED', 'DELETED'].map((s) => ({ value: s, label: titleCase(s) }))} testId="users-status" />
      </Toolbar>
      <PagedTable<AdminUser>
        query={query}
        caption="Users"
        testId="users-table"
        rowKey={(u) => u.id}
        empty="No users match."
        minWidth={760}
        columns={[
          {
            header: 'Name',
            cell: (u) => (
              <Link href={`/admin/users/${u.id}`} className="font-bold text-primary hover:underline" data-testid="user-link">
                {u.fullName}
              </Link>
            ),
          },
          { header: 'Email', cell: (u) => u.email, className: 'break-all' },
          { header: 'Phone', cell: (u) => u.phone ?? '—' },
          { header: 'Role', cell: (u) => ROLE_LABEL[u.role] ?? u.role },
          { header: 'Status', cell: (u) => <Badge tone={u.status === 'ACTIVE' ? 'green' : u.status === 'SUSPENDED' ? 'red' : 'neutral'}>{titleCase(u.status)}</Badge> },
          { header: 'Joined', cell: (u) => formatDate(u.createdAt), className: 'whitespace-nowrap' },
        ]}
      />
      {creating && (
        <StaffDialog
          onClose={() => setCreating(false)}
          onSaved={(u) => {
            toast(`Account created. An invitation has been sent to ${u.email}.`, 'success');
            query.reload();
          }}
        />
      )}
    </>
  );
}

export default function UsersPage() {
  return (
    <Require permission="users.view">
      <Users />
    </Require>
  );
}
