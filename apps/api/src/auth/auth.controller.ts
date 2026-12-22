import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Authenticated, AuthUser, CurrentUser, Public } from '../common/decorators';
import { DAY } from '../common/time';
import { ENV, Env } from '../config/env';
import { AuthService, SessionTokens } from './auth.service';
import {
  AcceptInviteDto,
  ChangePasswordDto,
  EmailDto,
  GoogleDto,
  LoginDto,
  MfaCodeDto,
  OtpRequestDto,
  OtpVerifyDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto';

export const REFRESH_COOKIE = 'sw_rt';
const COOKIE_PATH = '/api/v1/auth';

/** Tight limit for endpoints that accept a secret guess or send a message. */
const Sensitive = () => Throttle({ default: { limit: 10, ttl: 60_000 } });

const ACCEPTED = { message: 'If the details are valid, a message has been sent.' };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private client(req: Request) {
    return { ip: req.ip, userAgent: req.headers['user-agent'] };
  }

  private setCookie(res: Response, token: string): void {
    res.cookie(REFRESH_COOKIE, token, {
      httpOnly: true,
      secure: this.env.NODE_ENV === 'production' || this.env.NODE_ENV === 'staging',
      sameSite: 'strict',
      path: COOKIE_PATH,
      maxAge: this.env.REFRESH_TOKEN_TTL_DAYS * DAY,
    });
  }

  private clearCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
  }

  /**
   * A successful sign-in replaces whatever session this browser held before. That earlier
   * session is ended here, on the server, so it does not linger just because the browser never
   * managed to deliver its sign-out (offline, closed tab) or because a different person signs in.
   */
  private async replaceSession(req: Request, res: Response, tokens: SessionTokens) {
    const previous = req.cookies?.[REFRESH_COOKIE];
    if (typeof previous === 'string' && previous && previous !== tokens.refreshToken) {
      await this.auth.logoutByRefreshToken(previous);
    }
    return this.respond(res, tokens);
  }

  /** The refresh token goes in the cookie only; it is never exposed to page scripts. */
  private respond(res: Response, tokens: SessionTokens) {
    this.setCookie(res, tokens.refreshToken);
    const { refreshToken: _omit, ...body } = tokens;
    return body;
  }

  /** Cookie-authenticated endpoints refuse requests that a browser sent from another site. */
  private checkOrigin(req: Request): void {
    const origin = req.headers.origin;
    if (origin && origin !== this.env.WEB_ORIGIN) throw new ForbiddenException('Cross-site request refused');
  }

  @Post('register')
  @HttpCode(202)
  @Public()
  @Sensitive()
  async register(@Body() dto: RegisterDto) {
    await this.auth.register(dto);
    return ACCEPTED;
  }

  @Post('verify-email')
  @HttpCode(200)
  @Public()
  @Sensitive()
  async verifyEmail(@Body() dto: VerifyEmailDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.replaceSession(req, res, await this.auth.verifyEmail(dto.email, dto.code, dto.password, this.client(req)));
  }

  @Post('resend-verification')
  @HttpCode(202)
  @Public()
  @Sensitive()
  async resend(@Body() dto: EmailDto) {
    await this.auth.resendVerification(dto.email);
    return ACCEPTED;
  }

  @Post('login')
  @HttpCode(200)
  @Public()
  @Sensitive()
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.replaceSession(req, res, await this.auth.login(dto.email, dto.password, this.client(req)));
  }

  @Post('otp/request')
  @HttpCode(202)
  @Public()
  @Sensitive()
  async otpRequest(@Body() dto: OtpRequestDto) {
    await this.auth.requestLoginCode(dto.identifier);
    return ACCEPTED;
  }

  @Post('otp/verify')
  @HttpCode(200)
  @Public()
  @Sensitive()
  async otpVerify(@Body() dto: OtpVerifyDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.replaceSession(req, res, await this.auth.loginWithCode(dto.identifier, dto.code, this.client(req)));
  }

  @Post('google')
  @HttpCode(200)
  @Public()
  @Sensitive()
  async google(@Body() dto: GoogleDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.replaceSession(req, res, await this.auth.loginWithGoogle(dto.idToken, this.client(req)));
  }

  @Post('refresh')
  @HttpCode(200)
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.checkOrigin(req);
    try {
      const tokens = await this.auth.refresh(req.cookies?.[REFRESH_COOKIE]);
      this.setCookie(res, tokens.refreshToken);
      return { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn };
    } catch (e) {
      if ((e as any)?.getStatus?.() === 401) this.clearCookie(res);
      throw e;
    }
  }

  @Post('logout')
  @HttpCode(204)
  @Public()
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.checkOrigin(req);
    await this.auth.logoutByRefreshToken(req.cookies?.[REFRESH_COOKIE]);
    this.clearCookie(res);
  }

  @Post('password/forgot')
  @HttpCode(202)
  @Public()
  @Sensitive()
  async forgot(@Body() dto: EmailDto) {
    await this.auth.forgotPassword(dto.email);
    return ACCEPTED;
  }

  @Post('password/reset')
  @HttpCode(204)
  @Public()
  @Sensitive()
  async reset(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto.token, dto.password);
  }

  /** A new member of staff chooses their password with the single-use token from their invitation. */
  @Post('invite/accept')
  @HttpCode(204)
  @Public()
  @Sensitive()
  async acceptInvite(@Body() dto: AcceptInviteDto, @Req() req: Request) {
    await this.auth.acceptStaffInvite(dto.token, dto.password, this.client(req));
  }

  @Post('password/change')
  @HttpCode(204)
  @ApiBearerAuth()
  @Authenticated()
  @Sensitive()
  async change(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto, @Req() req: Request) {
    await this.auth.changePassword(user, { currentPassword: dto.currentPassword, stepUpCode: dto.stepUpCode }, dto.newPassword, this.client(req));
  }

  @Post('step-up/request')
  @HttpCode(202)
  @ApiBearerAuth()
  @Authenticated()
  @Sensitive()
  async stepUp(@CurrentUser() user: AuthUser) {
    await this.auth.requestStepUp(user);
    return ACCEPTED;
  }

  @Get('me')
  @ApiBearerAuth()
  @Authenticated({ allowWithoutMfa: true })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user);
  }

  @Get('sessions')
  @ApiBearerAuth()
  @Authenticated()
  async sessions(@CurrentUser() user: AuthUser) {
    const items = await this.auth.listSessions(user.id);
    return items.map((s) => ({ ...s, current: s.id === user.sessionId }));
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @ApiBearerAuth()
  @Authenticated()
  async revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.auth.revokeSession(user.id, id);
  }

  @Post('mfa/setup')
  @HttpCode(200)
  @ApiBearerAuth()
  @Authenticated({ allowWithoutMfa: true })
  mfaSetup(@CurrentUser() user: AuthUser) {
    return this.auth.mfaSetup(user);
  }

  @Post('mfa/enable')
  @HttpCode(200)
  @ApiBearerAuth()
  @Authenticated({ allowWithoutMfa: true })
  @Sensitive()
  mfaEnable(@CurrentUser() user: AuthUser, @Body() dto: MfaCodeDto) {
    return this.auth.mfaEnable(user, dto.code);
  }

  @Post('mfa/verify')
  @HttpCode(204)
  @ApiBearerAuth()
  @Authenticated({ allowWithoutMfa: true })
  @Sensitive()
  async mfaVerify(@CurrentUser() user: AuthUser, @Body() dto: MfaCodeDto, @Req() req: Request) {
    await this.auth.mfaVerify(user, dto.code, this.client(req));
  }
}
