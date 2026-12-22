'use client';

import { useState } from 'react';
import { Actions, ConfirmDialog, ErrorBox, FormDialog, PagedTable, PageHeader, RowAction, SearchBox, Toolbar, useFields, usePaged, FILTER, withAll } from '@/components/admin/kit';
import { ActiveBadge } from '@/components/admin/parts';
import { Require } from '@/components/admin/session';
import { length, pattern } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Checkbox, Select, TextArea, TextField } from '@/components/ui/controls';
import { PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useQuery } from '@/lib/hooks';
import { Markdown } from '@/lib/markdown';
import { formatDateTime } from '@/lib/time';

interface PageRow {
  slug: string;
  title: string;
  published: boolean;
  updatedAt: string;
}
interface FullPage extends PageRow {
  bodyMd: string;
}

const MAX_BODY = 50_000;

function PageForm({ page, onSaved, onClose }: { page: FullPage | null; onSaved: () => void; onClose: () => void }) {
  const f = useFields({ slug: page?.slug ?? '', title: page?.title ?? '', bodyMd: page?.bodyMd ?? '', published: page?.published ?? false });
  const [preview, setPreview] = useState(false);
  const submit = async () => {
    const ok = f.validate({
      slug: page ? null : pattern(/^[a-z0-9-]{2,60}$/, 'The address must be 2 to 60 lower-case letters, digits or dashes'),
      title: length(1, 150, 'Title'),
      bodyMd: (v) => (v.length > MAX_BODY ? `The page can be at most ${MAX_BODY} characters` : null),
    });
    if (!ok) {
      setPreview(false);
      return false;
    }
    const body = { title: f.v.title.trim(), bodyMd: f.v.bodyMd, published: f.v.published };
    if (page) await api(`/admin/content/pages/${page.slug}`, { method: 'PATCH', body });
    else await api('/admin/content/pages', { method: 'POST', body: { ...body, slug: f.v.slug.trim() } });
    onSaved();
  };
  return (
    <FormDialog title={page ? `Edit “${page.title}”` : 'Add a page'} submitLabel={page ? 'Save changes' : 'Create page'} onSubmit={submit} onClose={onClose} size="lg" testId="content-page">
      <TextField label="Web address" {...f.text('slug')} required disabled={!!page} maxLength={60} hint={page ? 'The address cannot change.' : 'Lower-case letters, digits and dashes, e.g. terms'} data-testid="content-page-slug" />
      <TextField label="Title" {...f.text('title')} required maxLength={150} data-testid="content-page-title" />
      <div className="flex gap-2" role="group" aria-label="Editor view">
        <Button size="sm" variant={preview ? 'outline' : 'tint'} aria-pressed={!preview} onClick={() => setPreview(false)} data-testid="content-page-write">
          Write
        </Button>
        <Button size="sm" variant={preview ? 'tint' : 'outline'} aria-pressed={preview} onClick={() => setPreview(true)} data-testid="content-page-preview">
          Preview
        </Button>
      </div>
      {preview ? (
        <div className="min-h-40 rounded-card border border-line/60 p-4" data-testid="content-page-preview-pane">
          {f.v.bodyMd.trim() ? <Markdown source={f.v.bodyMd} /> : <p className="text-sm text-secondary">Nothing to preview yet.</p>}
        </div>
      ) : (
        <TextArea label="Body (Markdown)" {...f.text('bodyMd')} className="min-h-64 font-mono" maxLength={MAX_BODY} hint="Headings (#), lists (-), **bold**, *italic* and [links](https://example.test) are supported. HTML is shown as text." data-testid="content-page-body" />
      )}
      <Checkbox label="Published (visible on the site)" {...f.check('published')} data-testid="content-page-published" />
    </FormDialog>
  );
}

/** Loads the full page (the list has no body) before opening the editor. */
function EditPage({ slug, onSaved, onClose }: { slug: string; onSaved: () => void; onClose: () => void }) {
  const q = useQuery(`admin:content-page:${slug}`, (signal) => api<FullPage>(`/admin/content/pages/${slug}`, { signal }));
  if (q.error) {
    return (
      <FormDialog title="Edit page" submitLabel="Close" onSubmit={async () => undefined} onClose={onClose} testId="content-page">
        <ErrorBox error={q.error} onRetry={q.reload} />
      </FormDialog>
    );
  }
  if (!q.data) {
    return (
      <FormDialog title="Edit page" submitLabel="Close" onSubmit={async () => undefined} onClose={onClose} testId="content-page">
        <PageLoading />
      </FormDialog>
    );
  }
  return <PageForm page={q.data} onSaved={onSaved} onClose={onClose} />;
}

function Pages() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [published, setPublished] = useState('');
  const query = usePaged<PageRow>('/admin/content/pages', { search, published });
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [removing, setRemoving] = useState<PageRow | null>(null);
  const saved = () => {
    toast('Page saved.', 'success');
    query.reload();
  };
  return (
    <>
      <PageHeader title="Pages" description="Terms, privacy, about and similar pages, written in Markdown.">
        <Button size="sm" onClick={() => setEditing('new')} data-testid="content-page-create">
          Add page
        </Button>
      </PageHeader>
      <Toolbar>
        <SearchBox label="Search" placeholder="Title or web address" onSearch={setSearch} testId="content-pages-search" />
        <Select label="Status" value={published} onChange={setPublished} options={withAll([{ value: 'true', label: 'Published' }, { value: 'false', label: 'Draft' }])} wrapClassName={FILTER} data-testid="content-pages-published" />
      </Toolbar>
      <PagedTable<PageRow>
        query={query}
        caption="Content pages"
        testId="content-pages-table"
        rowKey={(p) => p.slug}
        empty="No pages match."
        columns={[
          { header: 'Title', cell: (p) => <span className="font-semibold">{p.title}</span> },
          { header: 'Address', cell: (p) => `/${p.slug}` },
          { header: 'Status', cell: (p) => <ActiveBadge active={p.published} on="Published" off="Draft" /> },
          { header: 'Updated', cell: (p) => formatDateTime(p.updatedAt), className: 'whitespace-nowrap' },
          {
            header: 'Actions',
            align: 'right',
            cell: (p) => (
              <Actions>
                <RowAction onClick={() => setEditing(p.slug)} testId="content-page-edit">
                  Edit
                </RowAction>
                <RowAction danger onClick={() => setRemoving(p)} testId="content-page-delete">
                  Delete
                </RowAction>
              </Actions>
            ),
          },
        ]}
      />
      {editing === 'new' && <PageForm page={null} onSaved={saved} onClose={() => setEditing(null)} />}
      {editing && editing !== 'new' && <EditPage slug={editing} onSaved={saved} onClose={() => setEditing(null)} />}
      {removing && (
        <ConfirmDialog
          title={`Delete “${removing.title}”?`}
          confirmLabel="Delete page"
          danger
          testId="content-page-delete"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(`/admin/content/pages/${removing.slug}`, { method: 'DELETE' });
            toast('Page deleted.', 'success');
            query.reload();
          }}
        >
          The page at /{removing.slug} is removed for good. To take it off the site but keep the text, unpublish it instead.
        </ConfirmDialog>
      )}
    </>
  );
}

export default function ContentPagesPage() {
  return (
    <Require permission="content.manage">
      <Pages />
    </Require>
  );
}
