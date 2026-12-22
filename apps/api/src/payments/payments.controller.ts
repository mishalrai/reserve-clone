import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeController, ApiHeader, ApiTags } from '@nestjs/swagger';
import { IsIn, IsString, Matches, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { Authenticated, AuthUser, CurrentUser, Public } from '../common/decorators';
import { ENV, Env } from '../config/env';
import { Inject } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { PaymentSimulator } from './simulator.service';

class StartDto {
  @IsString() @MaxLength(40) bookingId: string;
}

class VerifyDto {
  @IsString() @Matches(/^[A-Za-z0-9-]{1,20}$/) txnId: string;
}

@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @Authenticated()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  start(@CurrentUser() user: AuthUser, @Body() dto: StartDto, @Headers('idempotency-key') key?: string) {
    if (!key || !/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw new BadRequestException('Idempotency-Key header is required');
    return this.payments.start(user, dto.bookingId, key);
  }

  @Post('verify')
  @HttpCode(200)
  @Authenticated()
  verify(@CurrentUser() user: AuthUser, @Body() dto: VerifyDto) {
    return this.payments.verifyForUser(user, dto.txnId);
  }

  @Get('booking/:bookingId')
  @Authenticated()
  list(@CurrentUser() user: AuthUser, @Param('bookingId') bookingId: string) {
    return this.payments.listForBooking(user, bookingId);
  }
}

class DecideDto {
  @IsString() @Matches(/^[A-Za-z0-9-]{1,20}$/) txnId: string;
  @IsIn(['SUCCESS', 'FAILED']) outcome: 'SUCCESS' | 'FAILED';
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The simulated bank pages. Registered only when the simulator is switched on. */
@ApiExcludeController()
@Controller('simulator')
export class SimulatorController {
  constructor(
    private readonly simulator: PaymentSimulator,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private page(res: Response, status: number, body: string): void {
    res
      .status(status)
      .setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
      .type('html')
      .send(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment simulator</title>` +
          `<style>body{font-family:system-ui,sans-serif;max-width:420px;margin:60px auto;padding:0 16px;color:#1a202c}.box{border:1px solid #c3d4e9;border-radius:10px;padding:24px}button{font:inherit;padding:12px 16px;border-radius:6px;border:0;cursor:pointer;width:100%;margin-top:10px}.ok{background:#1f4fd8;color:#fff}.no{background:#eef1f6}small{color:#596780}</style></head>` +
          `<body><div class="box">${body}</div></body></html>`,
      );
  }

  @Post('connectipswebgw/loginpage')
  @HttpCode(200)
  @Public()
  login(@Body() body: Record<string, string>, @Res() res: Response): void {
    if (!this.env.PAYMENT_SIMULATOR) return void res.status(404).end();
    const opened = this.simulator.open(body ?? {});
    if (!opened.ok) return this.page(res, 400, `<h1>Request refused</h1><p>${esc(opened.reason)}</p>`);
    const form = (outcome: string, label: string, cls: string) =>
      `<form method="post" action="/api/v1/simulator/decide"><input type="hidden" name="txnId" value="${esc(opened.txnId)}"><input type="hidden" name="outcome" value="${outcome}"><button class="${cls}" type="submit">${label}</button></form>`;
    this.page(
      res,
      200,
      `<h1>Payment simulator</h1><p><small>This is a test page, not a bank. No money moves.</small></p>` +
        `<p>Transaction <strong>${esc(opened.txnId)}</strong><br>Amount <strong>NPR ${(opened.amountPaisa / 100).toFixed(2)}</strong></p>` +
        form('SUCCESS', 'Approve payment', 'ok') +
        form('FAILED', 'Decline payment', 'no'),
    );
  }

  @Post('decide')
  @Public()
  decide(@Body() dto: DecideDto, @Res() res: Response): void {
    if (!this.env.PAYMENT_SIMULATOR) return void res.status(404).end();
    if (!this.simulator.decide(dto.txnId, dto.outcome)) return this.page(res, 409, '<h1>Already decided</h1><p>This transaction is finished.</p>');
    // Like the real gateway: back to the merchant's fixed success or failure URL, carrying only the transaction id.
    const path = dto.outcome === 'SUCCESS' ? 'success' : 'failure';
    res.redirect(303, `${this.env.WEB_ORIGIN}/payment/connectips/${path}?TXNID=${encodeURIComponent(dto.txnId)}`);
  }
}
