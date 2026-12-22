import { createTestApp, resetDb, TestApp } from './helpers';

describe('job queue', () => {
  let t: TestApp;
  const ran: string[] = [];
  beforeAll(async () => {
    t = await createTestApp();
    t.jobs.register('test.record', async (p: { name: string }) => void ran.push(p.name));
    t.jobs.register('test.fail', async () => {
      throw new Error('boom');
    });
  });
  beforeEach(async () => {
    await resetDb(t);
    ran.length = 0;
  });
  afterAll(() => t.close());

  it('runs due jobs once and leaves future jobs alone, whatever the database time zone', async () => {
    await t.jobs.enqueue('test.record', { name: 'due' });
    await t.jobs.enqueue('test.record', { name: 'soon' }, { runAt: new Date(Date.now() + 30 * 60_000) });
    // Sessions in a zone far from UTC must behave the same as UTC ones.
    for (const zone of ['Asia/Kathmandu', 'America/Los_Angeles', 'UTC']) {
      await t.prisma.$executeRawUnsafe(`SET TIME ZONE '${zone}'`);
      await t.jobs.drain();
    }
    expect(ran).toEqual(['due']);
    expect(await t.prisma.job.count({ where: { status: 'PENDING' } })).toBe(1);
    expect(await t.prisma.job.count({ where: { status: 'DONE' } })).toBe(1);
  });

  it('does not reclaim a job that only just started running', async () => {
    await t.jobs.enqueue('test.record', { name: 'busy' });
    await t.prisma.job.updateMany({ data: { status: 'RUNNING', lockedAt: new Date() } });
    await t.jobs.drain();
    expect(ran).toEqual([]);
    await t.prisma.job.updateMany({ data: { lockedAt: new Date(Date.now() - 6 * 60_000) } });
    await t.jobs.drain();
    expect(ran).toEqual(['busy']);
  });

  it('retries a failing job with backoff and gives up after the limit', async () => {
    await t.jobs.enqueue('test.fail', {}, { maxAttempts: 2 });
    await t.jobs.drain();
    let job = await t.prisma.job.findFirstOrThrow();
    expect(job).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'boom' });
    expect(job.runAt.getTime()).toBeGreaterThan(Date.now() + 20_000);
    await t.prisma.job.update({ where: { id: job.id }, data: { runAt: new Date(Date.now() - 1000) } });
    await t.jobs.drain();
    job = await t.prisma.job.findFirstOrThrow();
    expect(job).toMatchObject({ status: 'FAILED', attempts: 2 });
  });

  it('a job enqueued in a transaction that rolls back never exists', async () => {
    await expect(
      t.prisma.$transaction(async (tx) => {
        await t.jobs.enqueue('test.record', { name: 'ghost' }, { tx });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await t.prisma.job.count()).toBe(0);
  });

  it('health readiness reports the queue', async () => {
    const res = await t.http.get('/api/v1/health/ready').expect(200);
    expect(res.body).toEqual({ status: 'ok', jobs: { failed: 0, overdue: 0 } });
    await t.http.get('/api/v1/health/live').expect(200);
  });
});
