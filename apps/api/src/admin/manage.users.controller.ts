import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Role, UserStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { AuthUser, ClientIp, CurrentUser, Permissions } from '../common/decorators';
import { PageQuery, paged } from '../common/pagination';
import { STAFF_ROLES } from '../rbac/permissions';
import { ManageUsersService } from './manage.users.service';
import { trim, trimLower } from './manage.util';

class UserQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsIn(['customer', 'staff']) kind?: 'customer' | 'staff';
  @IsOptional() @IsEnum(Role) role?: Role;
  @IsOptional() @IsEnum(UserStatus) status?: UserStatus;
}

class RoleDto {
  @IsEnum(Role) role: Role;
}

class StaffDto {
  @Transform(trimLower) @IsEmail() @MaxLength(254) email: string;
  @Transform(trim) @IsString() @Length(2, 80) fullName: string;
  @IsIn(STAFF_ROLES) role: Role;
}

@ApiTags('admin: users')
@ApiBearerAuth()
@Controller('admin/users')
export class ManageUsersController {
  constructor(private readonly users: ManageUsersService) {}

  @Get()
  @Permissions('users.view')
  async list(@Query() q: UserQuery) {
    const { items, total } = await this.users.list({ search: q.search, kind: q.kind, role: q.role, status: q.status, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('staff')
  @Permissions('users.roles')
  createStaff(@CurrentUser() user: AuthUser, @Body() dto: StaffDto, @ClientIp() ip?: string) {
    return this.users.createStaff(user, { email: dto.email, fullName: dto.fullName, role: dto.role }, ip);
  }

  @Get(':id')
  @Permissions('users.view')
  detail(@Param('id') id: string) {
    return this.users.detail(id);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @Permissions('users.manage')
  suspend(@CurrentUser() user: AuthUser, @Param('id') id: string, @ClientIp() ip?: string) {
    return this.users.suspend(user, id, ip);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @Permissions('users.manage')
  reactivate(@CurrentUser() user: AuthUser, @Param('id') id: string, @ClientIp() ip?: string) {
    return this.users.reactivate(user, id, ip);
  }

  @Patch(':id/role')
  @Permissions('users.roles')
  changeRole(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: RoleDto, @ClientIp() ip?: string) {
    return this.users.changeRole(user, id, dto.role, ip);
  }

  /** For staff who have not yet accepted: a new single-use invitation; the earlier link stops working. */
  @Post(':id/invite')
  @HttpCode(200)
  @Permissions('users.roles')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  resendInvite(@CurrentUser() user: AuthUser, @Param('id') id: string, @ClientIp() ip?: string) {
    return this.users.resendInvite(user, id, ip);
  }

  @Post(':id/mfa-reset')
  @HttpCode(200)
  @Permissions('users.roles')
  resetMfa(@CurrentUser() user: AuthUser, @Param('id') id: string, @ClientIp() ip?: string) {
    return this.users.resetMfa(user, id, ip);
  }
}
