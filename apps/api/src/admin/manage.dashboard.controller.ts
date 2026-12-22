import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, Permissions } from '../common/decorators';
import { ManageDashboardService } from './manage.dashboard.service';

@ApiTags('admin: dashboard')
@ApiBearerAuth()
@Controller('admin/dashboard')
export class ManageDashboardController {
  constructor(private readonly dashboard: ManageDashboardService) {}

  @Get()
  @Permissions('dashboard.view')
  summary(@CurrentUser() user: AuthUser) {
    return this.dashboard.summary(user);
  }
}
