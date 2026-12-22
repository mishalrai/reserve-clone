import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';

interface Page {
  take: number;
  skip: number;
}

/**
 * Pages and FAQs are stored and returned as Markdown text exactly as written. Turning Markdown
 * into HTML, and sanitising that HTML, is the job of whatever renders it.
 */
@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── public ─────────────

  async publishedPage(slug: string) {
    const page = await this.prisma.contentPage.findFirst({ where: { slug, published: true }, select: { slug: true, title: true, bodyMd: true, updatedAt: true } });
    // An unpublished page and a page that does not exist look the same from outside.
    if (!page) throw new NotFoundException('Page not found');
    return page;
  }

  async publishedFaqs(q: Page) {
    const where = { published: true };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.faq.findMany({ where, select: { id: true, question: true, answer: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], take: q.take, skip: q.skip }),
      this.prisma.faq.count({ where }),
    ]);
    return { items, total };
  }

  /** Adds the address if it is new. The caller is told the same thing either way. */
  async subscribe(email: string, ip?: string): Promise<void> {
    const res = await this.prisma.newsletterSubscriber.createMany({ data: [{ email }], skipDuplicates: true });
    if (res.count === 0) return;
    const row = await this.prisma.newsletterSubscriber.findUnique({ where: { email }, select: { id: true } });
    await this.audit.log({ action: 'newsletter.subscribed', targetType: 'NewsletterSubscriber', targetId: row?.id, ip });
  }

  // ───────────── pages ─────────────

  async pages(q: Page & { search?: string; published?: boolean }) {
    const where: Prisma.ContentPageWhereInput = {
      ...(q.published === undefined ? {} : { published: q.published }),
      ...(q.search ? { OR: [{ slug: { contains: q.search, mode: 'insensitive' } }, { title: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.contentPage.findMany({ where, select: { slug: true, title: true, published: true, updatedAt: true }, orderBy: { slug: 'asc' }, take: q.take, skip: q.skip }),
      this.prisma.contentPage.count({ where }),
    ]);
    return { items, total };
  }

  async page(slug: string) {
    const page = await this.prisma.contentPage.findUnique({ where: { slug } });
    if (!page) throw new NotFoundException('Page not found');
    return page;
  }

  async createPage(actor: AuthUser, data: { slug: string; title: string; bodyMd: string; published?: boolean }) {
    if (await this.prisma.contentPage.findUnique({ where: { slug: data.slug }, select: { slug: true } })) {
      throw new ConflictException({ statusCode: 409, code: 'CONFLICT', message: 'A page with this slug already exists' });
    }
    // Drafts by default: publishing is a deliberate step.
    const page = await this.prisma.contentPage.create({ data: { ...data, published: data.published ?? false } });
    await this.audit.log({ actor, action: 'content.page_created', targetType: 'ContentPage', targetId: page.slug, meta: { published: page.published } });
    return page;
  }

  async updatePage(actor: AuthUser, slug: string, data: { title?: string; bodyMd?: string; published?: boolean }) {
    await this.page(slug);
    const page = await this.prisma.contentPage.update({ where: { slug }, data });
    await this.audit.log({ actor, action: 'content.page_updated', targetType: 'ContentPage', targetId: slug, meta: { fields: Object.keys(data), published: page.published } });
    return page;
  }

  async removePage(actor: AuthUser, slug: string): Promise<void> {
    await this.page(slug);
    await this.prisma.contentPage.delete({ where: { slug } });
    await this.audit.log({ actor, action: 'content.page_deleted', targetType: 'ContentPage', targetId: slug });
  }

  // ───────────── FAQs ─────────────

  async faqs(q: Page) {
    const [items, total] = await this.prisma.$transaction([
      this.prisma.faq.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], take: q.take, skip: q.skip }),
      this.prisma.faq.count(),
    ]);
    return { items, total };
  }

  async createFaq(actor: AuthUser, data: { question: string; answer: string; sortOrder?: number; published?: boolean }) {
    const faq = await this.prisma.faq.create({ data });
    await this.audit.log({ actor, action: 'content.faq_created', targetType: 'Faq', targetId: faq.id });
    return faq;
  }

  async updateFaq(actor: AuthUser, id: string, data: { question?: string; answer?: string; sortOrder?: number; published?: boolean }) {
    if (!(await this.prisma.faq.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('FAQ not found');
    const faq = await this.prisma.faq.update({ where: { id }, data });
    await this.audit.log({ actor, action: 'content.faq_updated', targetType: 'Faq', targetId: id, meta: { fields: Object.keys(data) } });
    return faq;
  }

  async removeFaq(actor: AuthUser, id: string): Promise<void> {
    const res = await this.prisma.faq.deleteMany({ where: { id } });
    if (res.count === 0) throw new NotFoundException('FAQ not found');
    await this.audit.log({ actor, action: 'content.faq_deleted', targetType: 'Faq', targetId: id });
  }

  // ───────────── newsletter ─────────────

  async subscribers(q: Page & { search?: string }) {
    const where: Prisma.NewsletterSubscriberWhereInput = q.search ? { email: { contains: q.search, mode: 'insensitive' } } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.newsletterSubscriber.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: q.take, skip: q.skip }),
      this.prisma.newsletterSubscriber.count({ where }),
    ]);
    return { items, total };
  }

  /** The whole list leaving the system is worth a line in the audit trail. */
  async exportSubscribers(actor: AuthUser, ip?: string) {
    const rows = await this.prisma.newsletterSubscriber.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: MAX_EXPORT_ROWS });
    await this.audit.log({ actor, action: 'newsletter.exported', targetType: 'NewsletterSubscriber', ip, meta: { rows: rows.length } });
    return rows;
  }
}

export const MAX_EXPORT_ROWS = 100_000;
