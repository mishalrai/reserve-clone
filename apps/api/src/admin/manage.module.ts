import { Module } from '@nestjs/common';
import { ManageAuditController } from './manage.audit.controller';
import { ManageAuditService } from './manage.audit.service';
import { ManageCatalogController } from './manage.catalog.controller';
import { ManageCatalogService } from './manage.catalog.service';
import { ManageDashboardController } from './manage.dashboard.controller';
import { ManageDashboardService } from './manage.dashboard.service';
import { ManagePromotionsController } from './manage.promotions.controller';
import { ManagePromotionsService } from './manage.promotions.service';
import { ManageReportsController } from './manage.reports.controller';
import { ManageReportsService } from './manage.reports.service';
import { ManageSettingsController } from './manage.settings.controller';
import { ManageSettingsService } from './manage.settings.service';
import { ManageUsersController } from './manage.users.controller';
import { ManageUsersService } from './manage.users.service';

export const MANAGE_CONTROLLERS = [
  ManageCatalogController,
  ManagePromotionsController,
  ManageUsersController,
  ManageAuditController,
  ManageSettingsController,
  ManageReportsController,
  ManageDashboardController,
];

/** Back-office management: catalogue, promotions, users, audit trail, settings, reports and the dashboard. */
@Module({
  controllers: MANAGE_CONTROLLERS,
  providers: [ManageCatalogService, ManagePromotionsService, ManageUsersService, ManageAuditService, ManageSettingsService, ManageReportsService, ManageDashboardService],
})
export class ManageModule {}
