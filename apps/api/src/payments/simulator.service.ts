import { Injectable } from '@nestjs/common';
import { generateKeyPairSync } from 'crypto';
import { ConnectIpsConfig, ConnectIpsTransport, buildValidationRequest, paymentMessage, validationMessage, verifyRsaSha256 } from './connectips';

type Outcome = 'PENDING' | 'SUCCESS' | 'FAILED';

/**
 * A stand-in for the bank's gateway that speaks the same protocol: it checks the request
 * signature, shows a pay / decline page, and answers the validation call. It exists so the
 * whole payment path can be exercised without bank credentials. It never loads in production
 * (configuration refuses to start), and it is not a shortcut around verification: our code
 * still signs, redirects and validates exactly as it does against the real gateway.
 */
@Injectable()
export class PaymentSimulator implements ConnectIpsTransport {
  readonly config: ConnectIpsConfig;
  private readonly publicKeyPem: string;
  private readonly txns = new Map<string, { amountPaisa: number; outcome: Outcome }>();

  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    this.publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    this.config = {
      baseUrl: '/api/v1/simulator',
      merchantId: '9999',
      appId: 'SIM-9999-APP-1',
      appName: 'Sawari Simulator',
      appPassword: 'simulator-password',
      privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    };
  }

  /** The gateway's login page: accepts the signed form, or refuses it. */
  open(fields: Record<string, string>): { ok: true; txnId: string; amountPaisa: number } | { ok: false; reason: string } {
    const required = ['MERCHANTID', 'APPID', 'APPNAME', 'TXNID', 'TXNDATE', 'TXNCRNCY', 'TXNAMT', 'REFERENCEID', 'REMARKS', 'PARTICULARS', 'TOKEN'];
    for (const k of required) if (typeof fields[k] !== 'string' || !fields[k]) return { ok: false, reason: `Missing ${k}` };
    if (fields.MERCHANTID !== this.config.merchantId || fields.APPID !== this.config.appId) return { ok: false, reason: 'Unknown merchant' };
    if (!verifyRsaSha256(paymentMessage(fields), fields.TOKEN, this.publicKeyPem)) return { ok: false, reason: 'Invalid token' };
    const amountPaisa = Number(fields.TXNAMT);
    if (!Number.isInteger(amountPaisa) || amountPaisa <= 0) return { ok: false, reason: 'Invalid amount' };
    const existing = this.txns.get(fields.TXNID);
    if (existing && existing.outcome !== 'PENDING') return { ok: false, reason: 'Duplicate transaction' };
    this.txns.set(fields.TXNID, { amountPaisa, outcome: 'PENDING' });
    return { ok: true, txnId: fields.TXNID, amountPaisa };
  }

  /** The customer's choice on the gateway page. A decided transaction cannot be changed. */
  decide(txnId: string, outcome: 'SUCCESS' | 'FAILED'): boolean {
    const txn = this.txns.get(txnId);
    if (!txn || txn.outcome !== 'PENDING') return false;
    txn.outcome = outcome;
    return true;
  }

  /** The gateway's validation API, including its authentication and signature checks. */
  async validate(req: ReturnType<typeof buildValidationRequest>): Promise<unknown> {
    const expectedAuth = `Basic ${Buffer.from(`${this.config.appId}:${this.config.appPassword}`).toString('base64')}`;
    if (req.authorization !== expectedAuth) throw new Error('ConnectIPS validation responded 401');
    const { merchantId, appId, referenceId, txnAmt, token } = req.body;
    if (!verifyRsaSha256(validationMessage(String(merchantId), appId, referenceId, txnAmt), token, this.publicKeyPem)) {
      return { status: 'ERROR', statusDesc: 'INVALID TOKEN' };
    }
    const txn = this.txns.get(referenceId);
    if (!txn) return { status: 'FAILED', statusDesc: 'TRANSACTION NOT FOUND', referenceId, txnAmt };
    // Like the real gateway, an amount that differs from what was paid is not confirmed.
    if (txn.amountPaisa !== txnAmt) return { status: 'FAILED', statusDesc: 'AMOUNT MISMATCH', referenceId, txnAmt: txn.amountPaisa };
    return {
      merchantId,
      appId,
      referenceId,
      txnAmt: txn.amountPaisa,
      status: txn.outcome === 'PENDING' ? 'PENDING' : txn.outcome,
      statusDesc: txn.outcome === 'SUCCESS' ? 'TRANSACTION SUCCESSFUL' : txn.outcome,
    };
  }

  /** Test hook: make the gateway report a different amount than was requested. */
  tamperAmount(txnId: string, amountPaisa: number): void {
    const txn = this.txns.get(txnId);
    if (txn) txn.amountPaisa = amountPaisa;
  }
}
