import { BadRequestException, Injectable } from '@nestjs/common';
import { ZodError } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/decorators';
import { Settings, SettingsService } from '../settings/settings.service';

@Injectable()
export class ManageSettingsService {
  constructor(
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
    this.settings.invalidate();
    let next: Settings;
    try {
      next = await this.settings.update(patch);
    } catch (e) {
      if (e instanceof ZodError) {
        throw new BadRequestException({ statusCode: 400, code: 'INVALID_SETTINGS', message: e.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
      }
      if (e instanceof Error && e.message.startsWith('Unknown settings')) throw new BadRequestException({ statusCode: 400, code: 'INVALID_SETTINGS', message: e.message });
      throw e;
    }
    await this.audit.log({ actor, action: 'settings.updated', targetType: 'Setting', ip, meta: { keys } });
    return next;
  }
}
