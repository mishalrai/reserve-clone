import { resetDb, Signed, signInStaff, TestApp } from './helpers';
import { ADMIN, API, createManageApp, parseCsv } from './manage-helpers';

describe('content', () => {
  let t: TestApp;
  let admin: Signed;

  beforeAll(async () => {
    t = await createManageApp();
  });
  beforeEach(async () => {
    await resetDb(t);
    admin = await signInStaff(t, 'ADMIN');
  });
  afterAll(() => t.close());

  const audited = (action: string, targetId?: string) => t.prisma.auditLog.count({ where: { action, actorId: admin.id, ...(targetId ? { targetId } : {}) } });

  describe('pages', () => {
    const pages = `${ADMIN}/content/pages`;
    const post = (body: object) => t.http.post(pages).set(admin.auth).send(body);

    it('a page is a draft until published, and only published pages are public', async () => {
      const made = await post({ slug: 'terms', title: ' Terms of Service ', bodyMd: '# Terms\n\nBe kind.' }).expect(201);
      expect(made.body).toMatchObject({ slug: 'terms', title: 'Terms of Service', published: false });
      await t.http.get(`${API}/content/pages/terms`).expect(404);
      // Staff can still read the draft.
      expect((await t.http.get(`${pages}/terms`).set(admin.auth).expect(200)).body.bodyMd).toBe('# Terms\n\nBe kind.');

      await t.http.patch(`${pages}/terms`).set(admin.auth).send({ published: true }).expect(200);
      const pub = await t.http.get(`${API}/content/pages/terms`).expect(200);
      expect(pub.body).toMatchObject({ slug: 'terms', title: 'Terms of Service', bodyMd: '# Terms\n\nBe kind.' });
      expect(pub.body).not.toHaveProperty('published');

      await t.http.patch(`${pages}/terms`).set(admin.auth).send({ published: false, title: 'Terms' }).expect(200);
      const hidden = await t.http.get(`${API}/content/pages/terms`).expect(404);
      const missing = await t.http.get(`${API}/content/pages/never-existed`).expect(404);
      // Nothing tells a hidden page from one that was never there.
      expect(hidden.body).toEqual(missing.body);
      // A session does not open it either: the public route is the public view.
      await t.http.get(`${API}/content/pages/terms`).set(admin.auth).expect(404);
      expect(await audited('content.page_created', 'terms')).toBe(1);
      expect(await audited('content.page_updated', 'terms')).toBe(2);
    });

    it('stores and returns Markdown as text, untouched', async () => {
      const bodyMd = '# Title\n\n<script>alert("x")</script>\n\n[link](javascript:alert(1)) & <b>bold</b>\n';
      await post({ slug: 'about-us', title: 'About', bodyMd, published: true }).expect(201);
      const res = await t.http.get(`${API}/content/pages/about-us`).expect(200);
      expect(res.body.bodyMd).toBe(bodyMd);
      expect(res.headers['content-type']).toMatch(/^application\/json/);
      expect((await t.prisma.contentPage.findUniqueOrThrow({ where: { slug: 'about-us' } })).bodyMd).toBe(bodyMd);
    });

    it('validates the slug, the title and the length of the body', async () => {
      const ok = { title: 'Page', bodyMd: 'text' };
      for (const slug of ['A', 'Terms', 'has space', 'under_score', 'a', 'x'.repeat(61), '../etc', 'terms/../x', 'términos', '']) await post({ ...ok, slug }).expect(400);
      await post({ ...ok, slug: 42 }).expect(400);
      await post({ slug: 'no-title', bodyMd: 'text' }).expect(400);
      await post({ slug: 'no-body', title: 'Page' }).expect(400);
      await post({ slug: 'too-long', title: 'Page', bodyMd: 'x'.repeat(50_001) }).expect(400);
      await post({ slug: 'html', title: 'Page', bodyMd: 'x', bodyHtml: '<p>x</p>' }).expect(400);
      await post({ slug: 'dated', title: 'Page', bodyMd: 'x', updatedAt: '2020-01-01' }).expect(400);
      expect(await t.prisma.contentPage.count()).toBe(0);
      await post({ slug: 'edge', title: 'Page', bodyMd: 'x'.repeat(50_000) }).expect(201);
      await post({ slug: 'a-1', title: 'Page', bodyMd: '' }).expect(201);
      await post({ slug: 'edge', title: 'Again', bodyMd: 'y' }).expect(409);
      expect((await t.prisma.contentPage.findUniqueOrThrow({ where: { slug: 'edge' } })).title).toBe('Page');
      await t.http.patch(`${pages}/edge`).set(admin.auth).send({ bodyMd: 'x'.repeat(50_001) }).expect(400);
      // The slug is the page's address and is not editable.
      await t.http.patch(`${pages}/edge`).set(admin.auth).send({ slug: 'moved' }).expect(400);
      await t.http.patch(`${pages}/nope`).set(admin.auth).send({ title: 'x' }).expect(404);
    });

    it('lists pages without their bodies, filters, and deletes', async () => {
      await post({ slug: 'privacy', title: 'Privacy', bodyMd: 'p', published: true }).expect(201);
      await post({ slug: 'refunds', title: 'Refund policy', bodyMd: 'r' }).expect(201);
      const list = await t.http.get(pages).set(admin.auth).expect(200);
      expect(list.body).toMatchObject({ total: 2, page: 1, pageSize: 20 });
      expect(list.body.items.map((p: { slug: string }) => p.slug)).toEqual(['privacy', 'refunds']);
      expect(list.body.items[0]).not.toHaveProperty('bodyMd');
      expect((await t.http.get(pages).query({ published: 'false' }).set(admin.auth).expect(200)).body.total).toBe(1);
      expect((await t.http.get(pages).query({ search: 'policy' }).set(admin.auth).expect(200)).body.total).toBe(1);
      expect((await t.http.get(pages).query({ pageSize: 1, page: 2 }).set(admin.auth).expect(200)).body.items[0].slug).toBe('refunds');

      await t.http.delete(`${pages}/privacy`).set(admin.auth).expect(204);
      await t.http.delete(`${pages}/privacy`).set(admin.auth).expect(404);
      await t.http.get(`${API}/content/pages/privacy`).expect(404);
      expect(await audited('content.page_deleted', 'privacy')).toBe(1);
    });
  });

  describe('FAQs', () => {
    const faqs = `${ADMIN}/content/faqs`;

    it('creates, orders, hides and deletes, and the public sees only published ones in order', async () => {
      const b = await t.http.post(faqs).set(admin.auth).send({ question: 'How do I pay?', answer: 'Cash or **connectIPS**.', sortOrder: 2 }).expect(201);
      const a = await t.http.post(faqs).set(admin.auth).send({ question: 'Can I cancel?', answer: 'Yes.', sortOrder: 1 }).expect(201);
      const draft = await t.http.post(faqs).set(admin.auth).send({ question: 'Not ready yet?', answer: 'Soon.', sortOrder: 0, published: false }).expect(201);

      const pub = await t.http.get(`${API}/content/faqs`).expect(200);
      expect(pub.body).toMatchObject({ total: 2, page: 1, pageSize: 20 });
      expect(pub.body.items).toEqual([
        { id: a.body.id, question: 'Can I cancel?', answer: 'Yes.' },
        { id: b.body.id, question: 'How do I pay?', answer: 'Cash or **connectIPS**.' },
      ]);
      expect((await t.http.get(`${API}/content/faqs`).query({ pageSize: 1, page: 2 }).expect(200)).body.items[0].id).toBe(b.body.id);
      await t.http.get(`${API}/content/faqs`).query({ published: 'false' }).expect(400);
      expect((await t.http.get(faqs).set(admin.auth).expect(200)).body.total).toBe(3);

      await t.http.patch(`${faqs}/${draft.body.id}`).set(admin.auth).send({ published: true, question: 'Ready now?' }).expect(200);
      await t.http.patch(`${faqs}/${a.body.id}`).set(admin.auth).send({ published: false }).expect(200);
      expect((await t.http.get(`${API}/content/faqs`).expect(200)).body.items.map((f: { question: string }) => f.question)).toEqual(['Ready now?', 'How do I pay?']);

      await t.http.delete(`${faqs}/${b.body.id}`).set(admin.auth).expect(204);
      await t.http.delete(`${faqs}/${b.body.id}`).set(admin.auth).expect(404);
      expect(await audited('content.faq_created')).toBe(3);
      expect(await audited('content.faq_updated')).toBe(2);
      expect(await audited('content.faq_deleted', b.body.id)).toBe(1);
    });

    it('validates input', async () => {
      const post = (body: object) => t.http.post(faqs).set(admin.auth).send(body);
      await post({ question: 'Hi', answer: 'x' }).expect(400);
      await post({ question: 'A question?' }).expect(400);
      await post({ question: 'A question?', answer: '' }).expect(400);
      await post({ question: 'A question?', answer: 'x'.repeat(5001) }).expect(400);
      await post({ question: 'A question?', answer: 'x', sortOrder: -1 }).expect(400);
      await post({ question: 'A question?', answer: 'x', sortOrder: 1.5 }).expect(400);
      await post({ question: 'A question?', answer: 'x', id: 'chosen' }).expect(400);
      await t.http.patch(`${faqs}/nope`).set(admin.auth).send({ answer: 'x' }).expect(404);
      expect(await t.prisma.faq.count()).toBe(0);
    });
  });

  describe('newsletter', () => {
    const url = `${API}/newsletter`;
    afterEach(() => {
      process.env.RATE_LIMIT_DISABLED = 'true';
    });

    it('answers the same whether or not the address is already on the list', async () => {
      const first = await t.http.post(url).send({ email: '  Reader@Example.TEST ' }).expect(202);
      const again = await t.http.post(url).send({ email: 'reader@example.test' }).expect(202);
      const other = await t.http.post(url).send({ email: 'someone.else@example.test' }).expect(202);
      expect(again.body).toEqual(first.body);
      expect(other.body).toEqual(first.body);
      expect(Object.keys(first.body)).toEqual(['message']);
      expect(again.headers['content-length']).toBe(first.headers['content-length']);
      expect(JSON.stringify(again.body)).not.toMatch(/already|exists|duplicate/i);

      const rows = await t.prisma.newsletterSubscriber.findMany({ orderBy: { createdAt: 'asc' } });
      expect(rows.map((r) => r.email)).toEqual(['reader@example.test', 'someone.else@example.test']);
      // The trail records that someone subscribed, never who.
      const logs = await t.prisma.auditLog.findMany({ where: { action: 'newsletter.subscribed' } });
      expect(logs).toHaveLength(2);
      expect(JSON.stringify(logs)).not.toContain('example.test');
      expect(logs.every((l) => l.actorId === null)).toBe(true);
    });

    it('needs no session, and a session changes nothing', async () => {
      await t.http.post(url).set(admin.auth).send({ email: 'staff.reader@example.test' }).expect(202);
      await t.http.post(url).set('Authorization', 'Bearer garbage').send({ email: 'staff.reader@example.test' }).expect(202);
      expect(await t.prisma.newsletterSubscriber.count()).toBe(1);
    });

    it('validates the address and takes nothing else', async () => {
      for (const email of ['', 'nope', 'a@b', 'two@@example.test', `${'x'.repeat(250)}@example.test`, 42, null, ['a@example.test']]) await t.http.post(url).send({ email }).expect(400);
      await t.http.post(url).send({}).expect(400);
      await t.http.post(url).send({ email: 'ok@example.test', id: 'chosen', createdAt: '2020-01-01' }).expect(400);
      await t.http.post(url).send({ email: 'ok@example.test', name: 'Reader' }).expect(400);
      expect(await t.prisma.newsletterSubscriber.count()).toBe(0);
    });

    it('is rate limited per address it is called from', async () => {
      process.env.RATE_LIMIT_DISABLED = 'false';
      const statuses: number[] = [];
      for (let i = 0; i < 8; i++) statuses.push((await t.http.post(url).send({ email: `flood${i}@example.test` })).status);
      expect(statuses).toEqual([202, 202, 202, 202, 202, 429, 429, 429]);
      expect(await t.prisma.newsletterSubscriber.count()).toBe(5);
    });

    it('staff page through subscribers and export them as CSV, with hostile addresses neutralised', async () => {
      const emails = ['=cmd@example.test', '+plus@example.test', '-dash@example.test', 'normal@example.test'];
      for (const email of emails) await t.http.post(url).send({ email }).expect(202);
      expect(await t.prisma.newsletterSubscriber.count()).toBe(4);
      await t.prisma.newsletterSubscriber.create({ data: { email: '@SUM(1+1),"x"@example.test' } });

      const subs = `${ADMIN}/newsletter/subscribers`;
      const page = await t.http.get(subs).query({ pageSize: 2 }).set(admin.auth).expect(200);
      expect(page.body).toMatchObject({ total: 5, page: 1, pageSize: 2 });
      expect(page.body.items).toHaveLength(2);
      expect((await t.http.get(subs).query({ search: 'NORMAL' }).set(admin.auth).expect(200)).body.total).toBe(1);
      await t.http.get(subs).query({ format: 'pdf' }).set(admin.auth).expect(400);

      const csv = await t.http.get(subs).query({ format: 'csv' }).set(admin.auth).expect(200);
      expect(csv.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(csv.headers['content-disposition']).toBe('attachment; filename="newsletter-subscribers.csv"');
      const rows = parseCsv(csv.text);
      expect(rows[0]).toEqual(['email', 'subscribed_at']);
      expect(rows.slice(1).map((r) => r[0])).toEqual(["'=cmd@example.test", "'+plus@example.test", "'-dash@example.test", 'normal@example.test', '\'@SUM(1+1),"x"@example.test']);
      for (const row of rows.slice(1)) {
        expect(row[0]).not.toMatch(/^[=+\-@\t\r]/);
        expect(row[1]).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      }
      expect(csv.text).toContain('"\'@SUM(1+1),""x""@example.test"');
      // Taking the list out is recorded, with a count and no addresses.
      const log = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'newsletter.exported' } });
      expect(log).toMatchObject({ actorId: admin.id, meta: { rows: 5 } });
      expect(JSON.stringify(log)).not.toContain('example.test');
    });
  });
});
