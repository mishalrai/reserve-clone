import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsInt, IsNumber, IsOptional, IsString, Length, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { AuthUser, ClientIp, CurrentUser, Permissions } from '../common/decorators';
import { ManageSettingsService } from './manage.settings.service';
import { defined, MAX_PAISA, trim, trimLower } from './manage.util';

class RefundTierDto {
  @IsNumber() @Min(0) @Max(8760) minHoursBefore: number;
  @IsInt() @Min(0) @Max(100) refundPercent: number;
}

/**
 * One optional field per setting. The shapes here keep junk out; the allowed ranges live with
 * the settings themselves and are enforced there on the whole resulting configuration.
 */
class SettingsPatchDto {
  @IsOptional() @IsInt() holdMinutes?: number;
  @IsOptional() @IsInt() minLeadMinutes?: number;
  @IsOptional() @IsInt() maxAdvanceDays?: number;
  @IsOptional() @IsInt() advancePercent?: number;
  @IsOptional() @IsInt() lumpSumMaxDays?: number;
  @IsOptional() @IsInt() roundTripIncludedDays?: number;
  @IsOptional() @IsBoolean() cashConfirmationRequired?: boolean;
  @IsOptional() @IsInt() maxUnpaidBookings?: number;
  @IsOptional() @IsNumber() confirmationDeadlineHours?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => RefundTierDto) fullPaymentRefundTiers?: RefundTierDto[];
  @IsOptional() @IsNumber() @Min(0) @Max(8760) advanceRefundMinHours?: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PAISA) refundTransactionFeePaisa?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(3, 30) supportPhone?: string;
  @IsOptional() @Transform(trimLower) @IsEmail() @MaxLength(254) supportEmail?: string;
}

@ApiTags('admin: settings')
@ApiBearerAuth()
@Controller('admin/settings')
export class ManageSettingsController {
  constructor(private readonly settings: ManageSettingsService) {}

  @Get()
  @Permissions('settings.manage')
  get() {
    return this.settings.get();
  }

  @Patch()
  @Permissions('settings.manage')
  update(@CurrentUser() user: AuthUser, @Body() dto: SettingsPatchDto, @ClientIp() ip?: string) {
    const { fullPaymentRefundTiers: tiers, ...rest } = defined(dto);
    // Tiers are copied field by field so only plain, known keys are stored.
    const patch = { ...rest, ...(tiers ? { fullPaymentRefundTiers: tiers.map((t) => ({ minHoursBefore: t.minHoursBefore, refundPercent: t.refundPercent })) } : {}) };
    return this.settings.update(user, patch, ip);
  }
}
