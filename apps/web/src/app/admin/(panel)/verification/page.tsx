'use client';

import { useEffect, useState } from 'react';
import { Actions, Dialog, FilterSelect, FormDialog, PagedTable, PageHeader, RowAction, Toolbar, useFields, usePaged } from '@/components/admin/kit';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminDocument } from '@/components/admin/types';
import { VehicleDocumentQueue } from '@/components/admin/vehicle-docs';
import { adminError, dateOnly, length, optional, saveBlob, titleCase, today } from '@/components/admin/util';
import { Input, Textarea } from '@/components/ui/field';
import { Alert, Badge, PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api, fetchFile } from '@/lib/api';
import { formatDateTime } from '@/lib/time';

const TYPE_LABEL: Record<AdminDocument['type'], string> = { DRIVING_LICENSE: 'Driving licence', NATIONAL_ID: 'National ID', PASSPORT: 'Passport' };

/** Loads the private file with the session and shows an image inline; a PDF is saved instead. */
function Viewer({ doc, onClose }: { doc: AdminDocument; onClose: () => void }) {
  const [state, setState] = useState<{ url?: string; pdf?: boolean; error?: string }>({});
  useEffect(() => {
    let url: string | undefined;
    let live = true;
    fetchFile(doc.file).then(
      (blob) => {
        if (!live) return;
        if (blob.type === 'application/pdf') {
          saveBlob(blob, `document-${doc.id}.pdf`);
          setState({ pdf: true });
        } else {
          url = URL.createObjectURL(blob);
          setState({ url });
        }
      },
      (e: unknown) => live && setState({ error: adminError(e) }),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc.file, doc.id]);
  return (
    <Dialog onClose={onClose} title={`${TYPE_LABEL[doc.type]}: ${doc.user.fullName}`} size="lg" testId="document-viewer">
      {state.error ? (
        <Alert testId="document-view-error">{state.error}</Alert>
      ) : state.pdf ? (
        <Alert tone="info" testId="document-pdf">
          This document is a PDF. It has been downloaded to your computer; open it from there.
        </Alert>
      ) : state.url ? (
        <>
          <img src={state.url} alt={`${TYPE_LABEL[doc.type]} uploaded by ${doc.user.fullName}`} className="mx-auto max-h-[70dvh] max-w-full rounded-btn" data-testid="document-image" />
          <p className="mt-3 text-center text-sm">
            <a href={state.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary hover:underline">
              Open full size in a new tab
            </a>
          </p>
        </>
      ) : (
        <PageLoading label="Loading document…" />
      )}
    </Dialog>
  );
}

function ReviewDialog({ doc, approve, onDone, onClose }: { doc: AdminDocument; approve: boolean; onDone: () => void; onClose: () => void }) {
  const licence = doc.type === 'DRIVING_LICENSE';
  // For a licence the date is deliberately not prefilled: the reviewer reads it off the document.
  const f = useFields({ expiresOn: licence ? '' : dateOnly(doc.expiresOn), note: '' });
  const submit = async () => {
    const ok = f.validate({
      expiresOn: approve && licence ? (v) => (!v ? 'Enter the expiry date shown on the licence' : v <= today() ? 'This licence has expired' : null) : null,
      note: approve ? optional(length(3, 300, 'The note')) : length(3, 300, 'The reason'),
    });
    if (!ok) return false;
    await api(`/admin/documents/${doc.id}/review`, {
      method: 'POST',
      body: { approve, ...(f.v.note.trim() ? { note: f.v.note.trim() } : {}), ...(approve && f.v.expiresOn ? { expiresOn: f.v.expiresOn } : {}) },
    });
    onDone();
  };
  return (
    <FormDialog title={approve ? `Approve this ${TYPE_LABEL[doc.type].toLowerCase()}?` : `Reject this ${TYPE_LABEL[doc.type].toLowerCase()}?`} submitLabel={approve ? 'Approve document' : 'Reject document'} danger={!approve} onSubmit={submit} onClose={onClose} testId={approve ? 'document-approve' : 'document-reject'}>
      <p className="text-sm">
        Uploaded by {doc.user.fullName} ({doc.user.email}){doc.number ? `, number ${doc.number}` : ''}.{doc.expiresOn ? ` The customer entered ${dateOnly(doc.expiresOn)} as the expiry date.` : ''}
      </p>
      {approve && (
        <Input
          label={licence ? 'Expiry date printed on the licence' : 'Expiry date (optional)'}
          type="date"
          {...f.text('expiresOn')}
          required={licence}
          hint={licence ? 'Read it from the document itself, not from what the customer typed.' : undefined}
          data-testid="document-expiry"
        />
      )}
      <Textarea label={approve ? 'Note (optional)' : 'Why it is not accepted (sent to the customer)'} {...f.text('note')} maxLength={300} data-testid="document-note" />
    </FormDialog>
  );
}

function Documents() {
  const toast = useToast();
  const [status, setStatus] = useState('PENDING');
  const query = usePaged<AdminDocument>('/admin/documents', { status });
  const [viewing, setViewing] = useState<AdminDocument | null>(null);
  const [reviewing, setReviewing] = useState<{ doc: AdminDocument; approve: boolean } | null>(null);
  return (
    <>
      <Toolbar>
        <FilterSelect label="Status" value={status} onChange={setStatus} all={null} options={['PENDING', 'APPROVED', 'REJECTED'].map((s) => ({ value: s, label: titleCase(s) }))} testId="documents-status" />
      </Toolbar>
      <PagedTable<AdminDocument>
        query={query}
        caption="Customer documents"
        testId="documents-table"
        rowKey={(d) => d.id}
        empty={status === 'PENDING' ? 'Nothing is waiting for review.' : 'No documents with this status.'}
        minWidth={760}
        columns={[
          { header: 'Uploaded', cell: (d) => formatDateTime(d.createdAt), className: 'whitespace-nowrap' },
          {
            header: 'Customer',
            cell: (d) => (
              <>
                <span className="block font-semibold">{d.user.fullName}</span>
                <span className="break-all text-xs text-secondary">{d.user.email}</span>
              </>
            ),
          },
          { header: 'Document', cell: (d) => TYPE_LABEL[d.type] ?? d.type },
          { header: 'Number', cell: (d) => d.number ?? '—' },
          { header: 'Expiry', cell: (d) => dateOnly(d.expiresOn) || '—', className: 'whitespace-nowrap' },
          {
            header: 'Status',
            cell: (d) => (
              <>
                <Badge tone={d.status === 'APPROVED' ? 'green' : d.status === 'REJECTED' ? 'red' : 'amber'}>{titleCase(d.status)}</Badge>
                {d.reviewNote && <span className="mt-1 block text-xs text-secondary">{d.reviewNote}</span>}
              </>
            ),
          },
          {
            header: 'Actions',
            align: 'right',
            cell: (d) => (
              <Actions>
                <RowAction onClick={() => setViewing(d)} testId="document-view">
                  View file
                </RowAction>
                {d.status === 'PENDING' && (
                  <>
                    <RowAction onClick={() => setReviewing({ doc: d, approve: true })} testId="document-approve">
                      Approve
                    </RowAction>
                    <RowAction danger onClick={() => setReviewing({ doc: d, approve: false })} testId="document-reject">
                      Reject
                    </RowAction>
                  </>
                )}
              </Actions>
            ),
          },
        ]}
      />
      {viewing && <Viewer doc={viewing} onClose={() => setViewing(null)} />}
      {reviewing && (
        <ReviewDialog
          doc={reviewing.doc}
          approve={reviewing.approve}
          onClose={() => setReviewing(null)}
          onDone={() => {
            toast(reviewing.approve ? 'Document approved.' : 'Document rejected.', 'success');
            query.reload();
          }}
        />
      )}
    </>
  );
}

/** Vehicle paperwork is reviewed here too, by staff who may also see vehicles (the files belong to them). */
function VehicleQueue() {
  const { can } = useAdmin();
  return can('vehicles.view') ? <VehicleDocumentQueue /> : null;
}

export default function VerificationPage() {
  return (
    <>
      <PageHeader title="Verification" description="Identity documents uploaded by customers, and paperwork uploaded for vehicles. Open the file before deciding." />
      <Require permission="verification.review">
        <Documents />
        <VehicleQueue />
      </Require>
    </>
  );
}
