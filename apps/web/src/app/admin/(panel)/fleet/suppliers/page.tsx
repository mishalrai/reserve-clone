'use client';

import { useState } from 'react';
import { Actions, ConfirmDialog, DataTable, FormDialog, PageHeader, RowAction, useFields } from '@/components/admin/kit';
import { ActiveBadge, ImageUpload, useSuppliers } from '@/components/admin/parts';
import { Require, useAdmin } from '@/components/admin/session';
import type { Supplier } from '@/components/admin/types';
import { email, length, optional, phone } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';

function SupplierDialog({ supplier, onSaved, onClose }: { supplier: Supplier | null; onSaved: () => void; onClose: () => void }) {
  const f = useFields({ name: supplier?.name ?? '', phone: supplier?.phone ?? '', email: supplier?.email ?? '' });
  const submit = async () => {
    if (!f.validate({ name: length(2, 80, 'Name'), phone: optional(phone), email: optional(email) })) return false;
    const phoneText = f.v.phone.trim();
    const emailText = f.v.email.trim();
    // When editing, an emptied field is sent as null so the stored value is removed; a new supplier simply leaves it out.
    const body = supplier
      ? { name: f.v.name.trim(), phone: phoneText || null, email: emailText || null }
      : { name: f.v.name.trim(), ...(phoneText ? { phone: phoneText } : {}), ...(emailText ? { email: emailText } : {}) };
    await api(supplier ? `/admin/suppliers/${supplier.id}` : '/admin/suppliers', { method: supplier ? 'PATCH' : 'POST', body });
    onSaved();
  };
  return (
    <FormDialog title={supplier ? `Edit ${supplier.name}` : 'Add a supplier'} submitLabel={supplier ? 'Save changes' : 'Add supplier'} onSubmit={submit} onClose={onClose} testId="supplier">
      <Input label="Name" {...f.text('name')} required maxLength={80} data-testid="supplier-name" />
      <Input label="Phone" {...f.text('phone')} hint="International format, e.g. +9779800000000" data-testid="supplier-phone" />
      <Input label="Email" type="email" {...f.text('email')} maxLength={254} data-testid="supplier-email" />
      {supplier && (
        <div className="flex flex-wrap items-center gap-3">
          {supplier.logo ? <img src={supplier.logo} alt={`${supplier.name} logo`} className="size-14 rounded-btn bg-field object-contain" /> : <span className="text-sm text-secondary">No logo yet.</span>}
          <ImageUpload label={supplier.logo ? 'Replace logo' : 'Upload logo'} path={`/admin/suppliers/${supplier.id}/logo`} onDone={onSaved} testId="supplier-logo-upload" />
        </div>
      )}
    </FormDialog>
  );
}

function Suppliers() {
  const { can } = useAdmin();
  const toast = useToast();
  const manage = can('suppliers.manage');
  const q = useSuppliers();
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const [toggling, setToggling] = useState<Supplier | null>(null);
  // The open dialog follows the reloaded row, so a new logo shows straight away.
  const current = editing && editing !== 'new' ? (q.data?.find((s) => s.id === editing.id) ?? editing) : null;

  return (
    <>
      <PageHeader title="Suppliers" description="Vehicle owners. They have no login of their own.">
        {manage && (
          <Button size="sm" onClick={() => setEditing('new')} data-testid="supplier-create">
            Add supplier
          </Button>
        )}
      </PageHeader>
      <DataTable<Supplier>
        caption="Suppliers"
        testId="suppliers-table"
        rows={q.data}
        error={q.error}
        onRetry={q.reload}
        rowKey={(s) => s.id}
        empty="No suppliers yet."
        columns={[
          {
            header: 'Supplier',
            cell: (s) => (
              <span className="flex items-center gap-3">
                {s.logo ? <img src={s.logo} alt="" className="size-8 rounded-btn bg-field object-contain" /> : <span className="size-8 rounded-btn bg-field" aria-hidden="true" />}
                <span className="font-semibold">{s.name}</span>
              </span>
            ),
          },
          { header: 'Phone', cell: (s) => s.phone ?? '—' },
          { header: 'Email', cell: (s) => s.email ?? '—', className: 'break-all' },
          { header: 'Vehicles', align: 'right', cell: (s) => s._count?.vehicles ?? '—' },
          { header: 'Drivers', align: 'right', cell: (s) => s._count?.drivers ?? '—' },
          { header: 'Status', cell: (s) => <ActiveBadge active={s.isActive} /> },
          {
            header: 'Actions',
            align: 'right',
            cell: (s) =>
              manage ? (
                <Actions>
                  <RowAction onClick={() => setEditing(s)} testId="supplier-edit">
                    Edit
                  </RowAction>
                  <RowAction danger={s.isActive} onClick={() => setToggling(s)} testId="supplier-toggle">
                    {s.isActive ? 'Deactivate' : 'Activate'}
                  </RowAction>
                </Actions>
              ) : null,
          },
        ]}
      />
      {editing && (
        <SupplierDialog
          supplier={current}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast('Supplier saved.', 'success');
            q.reload();
          }}
        />
      )}
      {toggling && (
        <ConfirmDialog
          title={toggling.isActive ? `Deactivate ${toggling.name}?` : `Activate ${toggling.name}?`}
          confirmLabel={toggling.isActive ? 'Deactivate' : 'Activate'}
          danger={toggling.isActive}
          testId="supplier-toggle"
          onClose={() => setToggling(null)}
          onConfirm={async () => {
            await api(`/admin/suppliers/${toggling.id}`, { method: 'PATCH', body: { isActive: !toggling.isActive } });
            toast(toggling.isActive ? 'Supplier deactivated.' : 'Supplier activated.', 'success');
            q.reload();
          }}
        >
          {toggling.isActive ? 'The supplier is marked inactive. Its vehicles keep their own status.' : 'The supplier is marked active again.'}
        </ConfirmDialog>
      )}
    </>
  );
}

export default function SuppliersPage() {
  return (
    <Require permission="vehicles.view">
      <Suppliers />
    </Require>
  );
}
