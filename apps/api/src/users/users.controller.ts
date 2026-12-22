import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ClientIp } from '../common/decorators';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { UserDocumentType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDate, IsEnum, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { memoryStorage } from 'multer';
import { PHONE_RE, StepUpDto } from '../auth/dto';
import { Authenticated, AuthUser, CurrentUser } from '../common/decorators';
import { MAX_UPLOAD_BYTES } from '../storage/storage.service';
import { UsersService } from './users.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blank = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

class ProfileDto {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 80) fullName?: string;
  @IsOptional() @IsBoolean() marketingOptIn?: boolean;
}

class PhoneDto {
  @Transform(trim) @Matches(PHONE_RE, { message: 'Phone number must be in international format, e.g. +9779800000000' }) phone: string;
}

class PhoneVerifyDto extends PhoneDto {
  /** The code texted to the new number. */
  @IsString() @Matches(/^\d{6}$/) code: string;
  /** Confirmation that it is the account holder: the password, or an emailed step-up code. */
  @IsOptional() @IsString() @MinLength(1) @MaxLength(128) password?: string;
  @IsOptional() @IsString() @Matches(/^\d{6}$/) stepUpCode?: string;
}

class DocumentDto {
  @IsEnum(UserDocumentType) type: UserDocumentType;
  @IsOptional() @Transform(blank) @Transform(trim) @IsString() @Matches(/^[A-Za-z0-9 /-]{3,40}$/) number?: string;
  @IsOptional() @Transform(blank) @Type(() => Date) @IsDate() expiresOn?: Date;
}

/** One file, held in memory, size-capped before it is read in full. */
export const singleUpload = () => FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 10 } });

@ApiTags('users')
@ApiBearerAuth()
@Controller('users/me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Patch()
  @Authenticated()
  update(@CurrentUser() user: AuthUser, @Body() dto: ProfileDto) {
    return this.users.updateProfile(user, dto);
  }

  @Post('phone')
  @HttpCode(202)
  @Authenticated()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async phone(@CurrentUser() user: AuthUser, @Body() dto: PhoneDto) {
    await this.users.requestPhone(user, dto.phone);
    return { message: 'If the number can be used, a code has been sent.' };
  }

  @Post('phone/verify')
  @HttpCode(200)
  @Authenticated()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  phoneVerify(@CurrentUser() user: AuthUser, @Body() dto: PhoneVerifyDto, @ClientIp() ip?: string) {
    return this.users.confirmPhone(user, dto.phone, dto.code, { password: dto.password, stepUpCode: dto.stepUpCode }, ip);
  }

  @Get('documents')
  @Authenticated()
  documents(@CurrentUser() user: AuthUser) {
    return this.users.documents(user);
  }

  @Post('documents')
  @Authenticated()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleUpload())
  addDocument(@CurrentUser() user: AuthUser, @Body() dto: DocumentDto, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('A file is required');
    return this.users.addDocument(user, file.buffer, dto);
  }

  @Delete('documents/:id')
  @HttpCode(204)
  @Authenticated()
  async removeDocument(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.users.removeDocument(user, id);
  }

  /** Irreversible, so the request must carry the password or an emailed step-up code. */
  @Post('delete')
  @HttpCode(204)
  @Authenticated()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async remove(@CurrentUser() user: AuthUser, @Body() dto: StepUpDto, @ClientIp() ip?: string) {
    await this.users.deleteAccount(user, dto, ip);
  }
}
