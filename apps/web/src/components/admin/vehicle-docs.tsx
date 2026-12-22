'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Actions, DataTable, Dialog, FilterSelect, FormDialog, PagedTable, Panel, RowAction, Toolbar, useFields, usePaged } from '@/components/admin/kit';
import type { QueuedVehicleDocument, VehicleDocument, VehicleDocumentType } from '@/components/admin/types';
import { adminError, dateOnly, length, optional, saveBlob, titleCase, today } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/field';
import { Alert, Badge, PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api, fetchFile } from '@/lib/api';
import { useQuery } from '@/lib/hooks';
import { formatDateTime } from '@/lib/time';

export const VEHICLE_DOCUMENT_LABEL: Record<VehicleDocumentType, string> = { BLUEBOOK: 'Bluebook', INSURANCE: 'Insurance', PERMIT: 'Route permit', OTHER: 'Other' };
const TYPES = Object.keys(VEHICLE_DOCUMENT_LABEL) as VehicleDocumentType[];
const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_BYTES = 5 * 1024 * 1024;

const labelOf = (d: VehicleDocument) => VEHICLE_DOCUMENT_LABEL[d.type] ?? d.type;

function StatusCell({ doc }: { doc: VehicleDocument }) {
  return (
    <>
      <Badge tone={doc.status === 'APPROVED' ? 'green' : doc.status === 'REJECTED' ? 'red' : 'amber'}>
        <span data-testid="vehicle-doc-status">{titleCase(doc.status)}</span>
      </Badge>
      {doc.reviewNote && (
        <span className="mt-1 block text-xs text-secondary" data-testid="vehicle-doc-note">
          {doc.reviewNote}
        </span>
      )}
    </>
  );
}

/** Loads the private file with the staff session. An image is shown; a PDF is saved to the computer. */
function Viewer({ doc, onClose }: { doc: VehicleDocument; onClose: () => void }) {
  const [state, setState] = useState<{ url?: string; pdf?: boolean; error?: string }>({});
  useEffect(() => {
    let url: string | undefined;
    let live = true;
    fetchFile(doc.file).then(
      (blob) => {
        if (!live) return;
        if (blob.type === 'application/pdf') {
          saveBlob(blob, `vehicle-document-${doc.id}.pdf`);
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
    <Dialog onClose={onClose} title={labelOf(doc)} size="lg" testId="vehicle-doc-viewer">
      {state.error ? (
        <Alert testId="vehicle-doc-view-error">{state.error}</Alert>
      ) : state.pdf ? (
        <Alert tone="info" testId="vehicle-doc-pdf">
          This document is a PDF. It has been downloaded to your computer; open it from there.
        </Alert>
      ) : state.url ? (
        <>
          <img src={state.url} alt={`${labelOf(doc)} document`} className="mx-auto max-h-[70dvh] max-w-full rounded-btn" data-testid="vehicle-doc-image" />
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

function ReviewDialog({ doc, approve, onDone, onClose }: { doc: VehicleDocument; approve: boolean; onDone: (next: VehicleDocument) => void; onClose: () => void }) {
  const f = useFields({ note: '' });
  const submit = async () => {
    if (!f.validate({ note: approve ? optional(length(3, 300, 'The note')) : length(3, 300, 'The reason') })) return false;
    // A refusal from the API (for example, approving a document you uploaded yourself) is shown by the dialog as the API words it.
    onDone(await api<VehicleDocument>(`/admin/vehicle-documents/${doc.id}/review`, { method: 'POST', body: { approve, ...(f.v.note.trim() ? { note: f.v.note.trim() } : {}) } }));
  };
  const name = labelOf(doc).toLowerCase();
  return (
    <FormDialog title={approve ? `Approve this ${name} document?` : `Reject this ${name} document?`} submitLabel={approve ? 'Approve document' : 'Reject document'} danger={!approve} onSubmit={submit} onClose={onClose} testId="vehicle-doc-review">
      <p className="text-sm">
        Uploaded {formatDateTime(doc.createdAt)}.{doc.expiresOn ? ` Expires on ${dateOnly(doc.expiresOn)}.` : ' No expiry date was recorded.'} Open the file before deciding. A document you uploaded yourself has to be approved by someone else.
      </p>
      <Textarea label={approve ? 'Note (optional)' : 'Why it is not accepted'} {...f.text('note')} required={!approve} maxLength={300} data-testid="vehicle-doc-review-note" />
    </FormDialog>
  );
}

/** "View file", and for a pending document "Approve" and "Reject", with the dialogs they open. */
function useDocumentActions(canReview: boolean, onReviewed: (next: VehicleDocument) => void) {
  const toast = useToast();
  const [viewing, setViewing] = useState<VehicleDocument | null>(null);
  const [reviewing, setReviewing] = useState<{ doc: VehicleDocument; approve: boolean } | null>(null);
  const cell = (d: VehicleDocument) => (
    <Actions>
      <RowAction onClick={() => setViewing(d)} testId="vehicle-doc-view">
        View file
      </RowAction>
      {canReview && d.status === 'PENDING' && (
        <>
          <RowAction onClick={() => setReviewing({ doc: d, approve: true })} testId="vehicle-doc-approve">
            Approve
          </RowAction>
          <RowAction danger onClick={() => setReviewing({ doc: d, approve: false })} testId="vehicle-doc-reject">
            Reject
          </RowAction>
        </>
      )}
    </Actions>
  );
  const dialogs = (
    <>
      {viewing && <Viewer doc={viewing} onClose={() => setViewing(null)} />}
      {reviewing && (
        <ReviewDialog
          doc={reviewing.doc}
          approve={reviewing.approve}
          onClose={() => setReviewing(null)}
          onDone={(next) => {
            toast(reviewing.approve ? 'Document approved.' : 'Document rejected.', 'success');
            onReviewed(next);
          }}
        />
      )}
    </>
  );
  return { cell, dialogs };
}

function UploadForm({ vehicleId, onDone }: { vehicleId: string; onDone: () => void }) {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const f = useFields({ type: 'BLUEBOOK', expiresOn: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const chosen = file.current?.files?.[0];
    if (!f.validate({ expiresOn: (v) => (v && v <= today() ? 'This document has expired' : null) })) return;
    if (!chosen) return setError('Choose the file to upload');
    if (!FILE_TYPES.includes(chosen.type)) return setError('Only JPEG, PNG, WebP or PDF files are accepted');
    if (chosen.size > MAX_BYTES) return setError('File is larger than 5 MB');
    setBusy(true);
    try {
      const form = new FormData();
      form.append('type', f.v.type);
      if (f.v.expiresOn) form.append('expiresOn', f.v.expiresOn);
      form.append('file', chosen);
      await api(`/admin/vehicles/${vehicleId}/documents`, { method: 'POST', form });
      f.setAll({ type: f.v.type, expiresOn: '' });
      if (file.current) file.current.value = '';
      toast('Document uploaded. It is now waiting for review.', 'success');
      onDone();
    } catch (err) {
      setError(adminError(err));
    }
    setBusy(false);
  };
  return (
    <form onSubmit={submit} noValidate className="mb-4 grid gap-3 rounded-card bg-page p-4 md:grid-cols-[12rem_12rem_minmax(0,1fr)_auto] md:items-end" data-testid="vehicle-doc-form">
      <Select label="Document" {...f.text('type')} data-testid="vehicle-doc-type">
        {TYPES.map((t) => (
          <option key={t} value={t}>
            {VEHICLE_DOCUMENT_LABEL[t]}
          </option>
        ))}
      </Select>
      <Input label="Expires on (optional)" type="date" min={today(1)} {...f.text('expiresOn')} data-testid="vehicle-doc-expiry" />
      <div className="min-w-0">
        <label htmlFor={`vehicle-doc-file-${vehicleId}`} className="mb-1.5 block text-sm font-semibold text-ink">
          File
        </label>
        <input id={`vehicle-doc-file-${vehicleId}`} ref={file} type="file" accept={FILE_TYPES.join(',')} className="block w-full text-sm" data-testid="vehicle-doc-file" disabled={busy} />
        <p className="mt-1 text-xs text-secondary">JPEG, PNG, WebP or PDF, up to 5 MB. Kept private: only staff can open it.</p>
      </div>
      <Button type="submit" variant="outline" loading={busy} data-testid="vehicle-doc-upload">
        Upload document
      </Button>
      {error && (
        <Alert className="md:col-span-4" testId="vehicle-doc-upload-error">
          {error}
        </Alert>
      )}
    </form>
  );
}

/** The paperwork panel on a vehicle's page: upload (vehicles.manage), list, and review (verification.review). */
export function VehicleDocuments({ vehicleId, canManage, canReview }: { vehicleId: string; canManage: boolean; canReview: boolean }) {
  const q = useQuery(`admin:vehicle-docs:${vehicleId}`, (signal) => api<VehicleDocument[]>(`/admin/vehicles/${vehicleId}/documents`, { signal }));
  const actions = useDocumentActions(canReview, q.reload);
  return (
    <Panel title="Documents" testId="vehicle-docs">
      {canManage && <UploadForm vehicleId={vehicleId} onDone={q.reload} />}
      <DataTable<VehicleDocument>
        caption="Vehicle documents"
        testId="vehicle-doc"
        rows={q.data}
        error={q.error}
        onRetry={q.reload}
        rowKey={(d) => d.id}
        empty={canManage ? 'No documents yet. Upload the bluebook, insurance and permit so they can be reviewed.' : 'No documents have been uploaded for this vehicle.'}
        minWidth={620}
        columns={[
          { header: 'Document', cell: (d) => <span className="font-semibold">{labelOf(d)}</span> },
          { header: 'Uploaded', cell: (d) => formatDateTime(d.createdAt), className: 'whitespace-nowrap' },
          { header: 'Expiry', cell: (d) => dateOnly(d.expiresOn) || '—', className: 'whitespace-nowrap' },
          { header: 'Status', cell: (d) => <StatusCell doc={d} /> },
          { header: 'Actions', align: 'right', cell: actions.cell },
        ]}
      />
      {actions.dialogs}
    </Panel>
  );
}

/** The review queue across all vehicles, for the Verification page. */
export function VehicleDocumentQueue() {
  const [status, setStatus] = useState('PENDING');
  const query = usePaged<QueuedVehicleDocument>('/admin/vehicle-documents', { status });
  const actions = useDocumentActions(true, query.reload);
  return (
    <section aria-labelledby="vehicle-doc-queue-title" className="mt-8" data-testid="vehicle-doc-queue">
      <h2 id="vehicle-doc-queue-title" className="text-lg font-bold">
        Vehicle documents
      </h2>
      <p className="mb-3 text-sm text-secondary">Bluebooks, insurance and permits uploaded for vehicles. Open the file before deciding; a document you uploaded yourself has to be approved by someone else.</p>
      <Toolbar>
        <FilterSelect label="Status" value={status} onChange={setStatus} all={null} options={['PENDING', 'APPROVED', 'REJECTED'].map((s) => ({ value: s, label: titleCase(s) }))} testId="vehicle-doc-queue-status" />
      </Toolbar>
      <PagedTable<QueuedVehicleDocument>
        query={query}
        caption="Vehicle documents"
        testId="vehicle-doc"
        rowKey={(d) => d.id}
        empty={status === 'PENDING' ? 'No vehicle documents are waiting for review.' : 'No vehicle documents with this status.'}
        minWidth={760}
        columns={[
          { header: 'Uploaded', cell: (d) => formatDateTime(d.createdAt), className: 'whitespace-nowrap' },
          {
            header: 'Vehicle',
            cell: (d) => (
              <>
                <Link href={`/admin/fleet/vehicles/${d.vehicle.id}`} className="block font-semibold text-primary hover:underline">
                  {d.vehicle.name}
                </Link>
                <span className="text-xs text-secondary">
                  {d.vehicle.plateNumber} · {d.vehicle.supplier.name}
                </span>
              </>
            ),
          },
          { header: 'Document', cell: (d) => labelOf(d) },
          { header: 'Expiry', cell: (d) => dateOnly(d.expiresOn) || '—', className: 'whitespace-nowrap' },
          { header: 'Status', cell: (d) => <StatusCell doc={d} /> },
          { header: 'Actions', align: 'right', cell: actions.cell },
        ]}
      />
      {actions.dialogs}
    </section>
  );
}
