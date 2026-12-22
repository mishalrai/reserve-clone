'use client';

import { useState } from 'react';
import { PagedTable, PageHeader, SearchBox, Toolbar, usePaged } from '@/components/admin/kit';
import { Require } from '@/components/admin/session';
import { adminError, saveBlob } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { fetchFile } from '@/lib/api';
import { formatDateTime } from '@/lib/time';

interface Subscriber {
  id: string;
  email: string;
  createdAt: string;
}

function Newsletter() {
  const [search, setSearch] = useState('');
  const query = usePaged<Subscriber>('/admin/newsletter/subscribers', { search });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      // Fetched with the session's bearer token and saved from memory; no token ever goes in a URL.
      saveBlob(await fetchFile('/api/v1/admin/newsletter/subscribers?format=csv'), 'newsletter-subscribers.csv');
    } catch (e) {
      setError(adminError(e));
    }
    setBusy(false);
  };
  return (
    <>
      <PageHeader title="Newsletter subscribers" description="Downloading the list is recorded in the audit log.">
        <Button size="sm" variant="outline" onClick={download} loading={busy} data-testid="newsletter-csv">
          Download CSV
        </Button>
      </PageHeader>
      {error && (
        <Alert className="mb-4" testId="newsletter-csv-error">
          The download failed. {error}
        </Alert>
      )}
      <Toolbar>
        <SearchBox label="Search" placeholder="Email address" onSearch={setSearch} maxLength={100} testId="newsletter-search" />
      </Toolbar>
      <PagedTable<Subscriber>
        query={query}
        caption="Newsletter subscribers"
        testId="newsletter-table"
        rowKey={(s) => s.id}
        empty="No subscribers match."
        minWidth={420}
        columns={[
          { header: 'Email', cell: (s) => s.email, className: 'break-all' },
          { header: 'Subscribed', cell: (s) => formatDateTime(s.createdAt), className: 'whitespace-nowrap' },
        ]}
      />
    </>
  );
}

export default function NewsletterPage() {
  return (
    <Require permission="content.manage">
      <Newsletter />
    </Require>
  );
}
