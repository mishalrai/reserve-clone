import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsDate, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Permissions } from '../common/decorators';
import { PageQuery, paged } from '../common/pagination';
import { ManageAuditService } from './manage.audit.service';
import { trim } from './manage.util';

class AuditQuery extends PageQuery {
  @IsOptional() @IsString() @MaxLength(40) actorId?: string;
  /** Prefix of the action name. Only the characters action names use, so it can never act as a pattern. */
  @IsOptional() @Transform(trim) @Matches(/^[a-z0-9_.]{1,60}$/) action?: string;
  @IsOptional() @Matches(/^[A-Za-z]{1,40}$/) targetType?: string;
  @IsOptional() @IsString() @MaxLength(80) targetId?: string;
  @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  @IsOptional() @Type(() => Date) @IsDate() to?: Date;
}

/** Read-only by design: there is no route that edits or deletes an audit entry. */
@ApiTags('admin: audit')
@ApiBearerAuth()
@Controller('admin/audit-logs')
export class ManageAuditController {
  constructor(private readonly audit: ManageAuditService) {}

  @Get()
  @Permissions('audit.view')
  async list(@Query() q: AuditQuery) {
    if (q.from && q.to && q.to <= q.from) throw new BadRequestException('to must be after from');
    const { items, total } = await this.audit.list({ actorId: q.actorId, action: q.action, targetType: q.targetType, targetId: q.targetId, from: q.from, to: q.to, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }
}
