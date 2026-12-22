import { BadRequestException, Injectable } from '@nestjs/common';
import { ZodError } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { Settings, SettingsService } from '../settings/settings.service';

@Injectable()
export class ManageSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  get(): Promise<Settings> {
    // Read fresh: an administrator looking at the settings page should never see a cached copy.
    this.settings.invalidate();
    return this.settings.get();
  }

  async update(actor: AuthUser, patch: Partial<Settings>, ip?: string): Promise<Settings> {
    const keys = Object.keys(patch).sort();
    if (keys.length === 0) throw new BadRequestException('Nothing to change');
    let next: Settings;
    try {
      // The change and its audit entry commit together, or not at all.
      next = await this.prisma.$transaction(async (tx) => {
        const updated = await this.settings.update(patch, tx);
        await this.audit.log({ actor, action: 'settings.updated', targetType: 'Setting', ip, meta: { keys } }, tx);
        return updated;
      });
    } catch (e) {
      if (e instanceof ZodError) {
        throw new BadRequestException({ statusCode: 400, code: 'INVALID_SETTINGS', message: e.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
      }
      if (e instanceof Error && e.message.startsWith('Unknown settings')) throw new BadRequestException({ statusCode: 400, code: 'INVALID_SETTINGS', message: e.message });
      throw e;
    }
    // Only now is the change visible to other connections, so only now is a fresh read correct.
    this.settings.invalidate();
    return next;
  }
}
