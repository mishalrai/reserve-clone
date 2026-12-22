import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { Authenticated, AuthUser, CurrentUser } from '../common/decorators';
import { PageQuery } from '../common/pagination';
import { NotificationsService } from './notifications.service';

class ListQuery extends PageQuery {
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  unread?: boolean;
}

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Authenticated()
  async list(@CurrentUser() user: AuthUser, @Query() q: ListQuery) {
    const [items, total, unread] = await this.notifications.list(user.id, { unreadOnly: q.unread, take: q.pageSize, skip: q.skip });
    return { items, total, unread, page: q.page, pageSize: q.pageSize };
  }

  @Post('read-all')
  @HttpCode(200)
  @Authenticated()
  async readAll(@CurrentUser() user: AuthUser) {
    return { updated: await this.notifications.markRead(user.id) };
  }

  @Post(':id/read')
  @HttpCode(200)
  @Authenticated()
  async read(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return { updated: await this.notifications.markRead(user.id, id) };
  }
}
