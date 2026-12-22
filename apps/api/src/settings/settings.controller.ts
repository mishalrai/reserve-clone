import { Controller, Get, Header } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators';
import { publicSettings, PublicSettings, SettingsService } from './settings.service';

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  /** The business rules and contact details the customer website shows. Nothing else is exposed. */
  @Get('public')
  @Public()
  @Header('Cache-Control', 'public, max-age=30')
  async publicValues(): Promise<PublicSettings> {
    return publicSettings(await this.settings.get());
  }
}
