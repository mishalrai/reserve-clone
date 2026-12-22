import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';

const trimLower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** E.164, e.g. +9779800000000. */
export const PHONE_RE = /^\+[1-9]\d{7,14}$/;

export class RegisterDto {
  @Transform(trim) @IsString() @Length(2, 80) fullName: string;
  @Transform(trimLower) @IsEmail() @MaxLength(254) email: string;
  @IsString() @MinLength(10) @MaxLength(128) password: string;
  @IsOptional() @IsBoolean() marketingOptIn?: boolean;
}

export class EmailDto {
  @Transform(trimLower) @IsEmail() @MaxLength(254) email: string;
}

export class VerifyEmailDto extends EmailDto {
  @IsString() @Matches(/^\d{6}$/) code: string;
  /** The password chosen at registration: proves the person verifying is the person who registered. */
  @IsString() @MinLength(1) @MaxLength(128) password: string;
}

export class LoginDto extends EmailDto {
  @IsString() @MinLength(1) @MaxLength(128) password: string;
}

export class OtpRequestDto {
  /** Email address or phone number in international format. */
  @Transform(trimLower) @IsString() @MaxLength(254) identifier: string;
}

export class OtpVerifyDto extends OtpRequestDto {
  @IsString() @Matches(/^\d{6}$/) code: string;
}

export class GoogleDto {
  @IsString() @MinLength(20) @MaxLength(4096) idToken: string;
}

export class ResetPasswordDto {
  @IsString() @Length(20, 200) token: string;
  @IsString() @MinLength(10) @MaxLength(128) password: string;
}

/** The token from the invitation email's link, and the password the new member of staff chooses. */
export class AcceptInviteDto {
  @IsString() @Length(20, 200) token: string;
  @IsString() @MinLength(10) @MaxLength(128) password: string;
}

export class ChangePasswordDto {
  @IsOptional() @IsString() @MaxLength(128) currentPassword?: string;
  /** For accounts with no password yet: a code from /auth/step-up/request. */
  @IsOptional() @IsString() @Matches(/^\d{6}$/) stepUpCode?: string;
  @IsString() @MinLength(10) @MaxLength(128) newPassword: string;
}

export class MfaCodeDto {
  /** Six-digit authenticator code, or a recovery code. */
  @Transform(trim) @IsString() @Length(6, 32) code: string;
}

/** Proof for step-up confirmation: the account password, or a code from /auth/step-up/request. */
export class StepUpDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(128) password?: string;
  @IsOptional() @IsString() @Matches(/^\d{6}$/) code?: string;
}
