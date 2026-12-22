'use client';

import { useState } from 'react';
import { Actions, ConfirmDialog, FormDialog, PagedTable, PageHeader, RowAction, useFields, usePaged } from '@/components/admin/kit';
import { ActiveBadge } from '@/components/admin/parts';
import { Require } from '@/components/admin/session';
import { integer, length } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Checkbox, NumberField, TextArea, TextField } from '@/components/ui/controls';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';

interface Faq {
  id: string;
  question: string;
  answer: string;
  sortOrder: number;
  published: boolean;
}

function FaqDialog({ faq, onSaved, onClose }: { faq: Faq | null; onSaved: () => void; onClose: () => void }) {
  const f = useFields({ question: faq?.question ?? '', answer: faq?.answer ?? '', sortOrder: String(faq?.sortOrder ?? 0), published: faq?.published ?? true });
  const submit = async () => {
    if (!f.validate({ question: length(3, 300, 'Question'), answer: length(1, 5000, 'Answer'), sortOrder: integer(0, 10_000, 'Sort order') })) return false;
    const body = { question: f.v.question.trim(), answer: f.v.answer.trim(), sortOrder: Number(f.v.sortOrder), published: f.v.published };
    await api(faq ? `/admin/content/faqs/${faq.id}` : '/admin/content/faqs', { method: faq ? 'PATCH' : 'POST', body });
    onSaved();
  };
  return (
    <FormDialog title={faq ? 'Edit question' : 'Add a question'} submitLabel={faq ? 'Save changes' : 'Add question'} onSubmit={submit} onClose={onClose} testId="faq">
      <TextField label="Question" {...f.text('question')} required maxLength={300} data-testid="faq-question" />
      <TextArea label="Answer" {...f.text('answer')} maxLength={5000} className="min-h-40" data-testid="faq-answer" />
      <NumberField label="Sort order" {...f.text('sortOrder')} hint="0 to 10000; lower comes first" data-testid="faq-sort" />
      <Checkbox label="Published (visible on the site)" {...f.check('published')} data-testid="faq-published" />
    </FormDialog>
  );
}

function Faqs() {
  const toast = useToast();
  const query = usePaged<Faq>('/admin/content/faqs', {}, { pageSize: 50 });
  const [editing, setEditing] = useState<Faq | 'new' | null>(null);
  const [removing, setRemoving] = useState<Faq | null>(null);
  return (
    <>
      <PageHeader title="FAQs">
        <Button size="sm" onClick={() => setEditing('new')} data-testid="faq-create">
          Add question
        </Button>
      </PageHeader>
      <PagedTable<Faq>
        query={query}
        caption="Frequently asked questions"
        testId="faqs-table"
        rowKey={(q) => q.id}
        empty="No questions yet."
        columns={[
          { header: 'Order', align: 'right', cell: (q) => q.sortOrder },
          {
            header: 'Question',
            cell: (q) => (
              <>
                <span className="block font-semibold">{q.question}</span>
                <span className="line-clamp-2 text-xs text-secondary">{q.answer}</span>
              </>
            ),
          },
          { header: 'Status', cell: (q) => <ActiveBadge active={q.published} on="Published" off="Draft" /> },
          {
            header: 'Actions',
            align: 'right',
            cell: (q) => (
              <Actions>
                <RowAction onClick={() => setEditing(q)} testId="faq-edit">
                  Edit
                </RowAction>
                <RowAction danger onClick={() => setRemoving(q)} testId="faq-delete">
                  Delete
                </RowAction>
              </Actions>
            ),
          },
        ]}
      />
      {editing && (
        <FaqDialog
          faq={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast('Question saved.', 'success');
            query.reload();
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Delete this question?"
          confirmLabel="Delete question"
          danger
          testId="faq-delete"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(`/admin/content/faqs/${removing.id}`, { method: 'DELETE' });
            toast('Question deleted.', 'success');
            query.reload();
          }}
        >
          “{removing.question}” is removed for good.
        </ConfirmDialog>
      )}
    </>
  );
}

export default function FaqsPage() {
  return (
    <Require permission="content.manage">
      <Faqs />
    </Require>
  );
}
