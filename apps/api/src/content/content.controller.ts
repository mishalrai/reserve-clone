import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import type { Response } from 'express';
import { defined, sendCsv, toBool, trim, trimLower } from '../admin/manage.util';
import { AuthUser, ClientIp, CurrentUser, Permissions, Public } from '../common/decorators';
import { PageQuery, paged } from '../common/pagination';
import { ContentService } from './content.service';

export const SLUG_RE = /^[a-z0-9-]{2,60}$/;
export const MAX_BODY_CHARS = 50_000;

class PageDto {
  @IsString() @Matches(SLUG_RE, { message: 'slug must be 2-60 lower-case letters, digits or dashes' }) slug: string;
  @Transform(trim) @IsString() @Length(1, 150) title: string;
  /** Markdown source. Stored and returned as text. */
  @IsString() @MaxLength(MAX_BODY_CHARS) bodyMd: string;
  @IsOptional() @IsBoolean() published?: boolean;
}
class PagePatchDto {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 150) title?: string;
  @IsOptional() @IsString() @MaxLength(MAX_BODY_CHARS) bodyMd?: string;
  @IsOptional() @IsBoolean() published?: boolean;
}
class PageListQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) search?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() published?: boolean;
}

class FaqDto {
  @Transform(trim) @IsString() @Length(3, 300) question: string;
  @Transform(trim) @IsString() @Length(1, 5000) answer: string;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) sortOrder?: number;
  @IsOptional() @IsBoolean() published?: boolean;
}
class FaqPatchDto {
  @IsOptional() @Transform(trim) @IsString() @Length(3, 300) question?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 5000) answer?: string;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) sortOrder?: number;
  @IsOptional() @IsBoolean() published?: boolean;
}

class NewsletterDto {
  @Transform(trimLower) @IsEmail() @MaxLength(254) email: string;
}
class SubscriberQuery extends PageQuery {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsIn(['json', 'csv']) format?: 'json' | 'csv';
}

const SUBSCRIBED = { message: 'Thanks. If this address was not on the list, it is now.' };

@ApiTags('content')
@Controller()
export class ContentController {
  constructor(private readonly content: ContentService) {}

  @Get('content/pages/:slug')
  @Public()
  page(@Param('slug') slug: string) {
    return this.content.publishedPage(slug);
  }

  @Get('content/faqs')
  @Public()
  async faqs(@Query() q: PageQuery) {
    const { items, total } = await this.content.publishedFaqs({ take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  /** Always answers the same, so the form cannot be used to find out who is subscribed. */
  @Post('newsletter')
  @HttpCode(202)
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async subscribe(@Body() dto: NewsletterDto, @ClientIp() ip?: string) {
    await this.content.subscribe(dto.email, ip);
    return SUBSCRIBED;
  }
}

@ApiTags('admin: content')
@ApiBearerAuth()
@Controller('admin')
export class ContentAdminController {
  constructor(private readonly content: ContentService) {}

  @Get('content/pages')
  @Permissions('content.manage')
  async pages(@Query() q: PageListQuery) {
    const { items, total } = await this.content.pages({ search: q.search, published: q.published, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Get('content/pages/:slug')
  @Permissions('content.manage')
  page(@Param('slug') slug: string) {
    return this.content.page(slug);
  }

  @Post('content/pages')
  @Permissions('content.manage')
  createPage(@CurrentUser() user: AuthUser, @Body() dto: PageDto) {
    return this.content.createPage(user, defined(dto));
  }

  @Patch('content/pages/:slug')
  @Permissions('content.manage')
  updatePage(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body() dto: PagePatchDto) {
    return this.content.updatePage(user, slug, defined(dto));
  }

  @Delete('content/pages/:slug')
  @HttpCode(204)
  @Permissions('content.manage')
  async removePage(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    await this.content.removePage(user, slug);
  }

  @Get('content/faqs')
  @Permissions('content.manage')
  async faqs(@Query() q: PageQuery) {
    const { items, total } = await this.content.faqs({ take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }

  @Post('content/faqs')
  @Permissions('content.manage')
  createFaq(@CurrentUser() user: AuthUser, @Body() dto: FaqDto) {
    return this.content.createFaq(user, defined(dto));
  }

  @Patch('content/faqs/:id')
  @Permissions('content.manage')
  updateFaq(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: FaqPatchDto) {
    return this.content.updateFaq(user, id, defined(dto));
  }

  @Delete('content/faqs/:id')
  @HttpCode(204)
  @Permissions('content.manage')
  async removeFaq(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.content.removeFaq(user, id);
  }

  @Get('newsletter/subscribers')
  @Permissions('content.manage')
  async subscribers(@CurrentUser() user: AuthUser, @Query() q: SubscriberQuery, @Res({ passthrough: true }) res: Response, @ClientIp() ip?: string) {
    if (q.format === 'csv') {
      const rows = await this.content.exportSubscribers(user, ip);
      return sendCsv(res, 'newsletter-subscribers', ['email', 'subscribed_at'], rows.map((r) => [r.email, r.createdAt]));
    }
    const { items, total } = await this.content.subscribers({ search: q.search, take: q.pageSize, skip: q.skip });
    return paged(items, total, q);
  }
}
