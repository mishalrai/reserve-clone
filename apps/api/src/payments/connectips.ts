import { createSign, createVerify } from 'crypto';

/**
 * ConnectIPS e-commerce integration (NCHL), implemented from the published merchant
 * integration format. To be confirmed field-by-field against NCHL's current document
 * during UAT onboarding; no UAT credentials were available when this was written.
 *
 * Flow: the browser POSTs a signed form to the gateway's login page; after payment the
 * gateway sends the browser back to our success or failure URL with TXNID; we then ask the
 * gateway's validation API, server to server, what actually happened. Only that answer counts.
 */

export interface ConnectIpsConfig {
  baseUrl: string;
  merchantId: string;
  appId: string;
  appName: string;
  appPassword: string;
  /** PEM private key matching the certificate registered with NCHL. */
  privateKeyPem: string;
}

export interface ConnectIpsTxn {
  txnId: string;
  /** Kathmandu calendar date of the transaction. */
  date: { day: number; month: number; year: number };
  amountPaisa: number;
  referenceId: string;
  remarks: string;
  particulars: string;
}

export type GatewayStatus = 'SUCCESS' | 'FAILED' | 'PENDING';

export interface ValidationResult {
  status: GatewayStatus;
  amountPaisa: number | null;
  providerRef: string | null;
  raw: Record<string, unknown>;
}

const pad = (n: number) => n.toString().padStart(2, '0');

export const signRsaSha256 = (message: string, privateKeyPem: string): string =>
  createSign('RSA-SHA256').update(message, 'utf8').sign(privateKeyPem, 'base64');

export const verifyRsaSha256 = (message: string, signature: string, publicKeyPem: string): boolean => {
  try {
    return createVerify('RSA-SHA256').update(message, 'utf8').verify(publicKeyPem, signature, 'base64');
  } catch {
    return false;
  }
};

/** The exact string the gateway expects to be signed for a payment request. */
export const paymentMessage = (f: Record<string, string>): string =>
  `MERCHANTID=${f.MERCHANTID},APPID=${f.APPID},APPNAME=${f.APPNAME},TXNID=${f.TXNID},TXNDATE=${f.TXNDATE},TXNCRNCY=${f.TXNCRNCY},TXNAMT=${f.TXNAMT},REFERENCEID=${f.REFERENCEID},REMARKS=${f.REMARKS},PARTICULARS=${f.PARTICULARS},TOKEN=TOKEN`;

/** The exact string signed for a validation request. */
export const validationMessage = (merchantId: string, appId: string, referenceId: string, amountPaisa: number): string =>
  `MERCHANTID=${merchantId},APPID=${appId},REFERENCEID=${referenceId},TXNAMT=${amountPaisa}`;

export function buildPaymentForm(cfg: ConnectIpsConfig, txn: ConnectIpsTxn): { url: string; fields: Record<string, string> } {
  if (!Number.isInteger(txn.amountPaisa) || txn.amountPaisa <= 0) throw new Error('Amount must be a positive whole number of paisa');
  if (!/^[A-Za-z0-9-]{1,20}$/.test(txn.txnId)) throw new Error('TXNID must be 1-20 letters, digits or hyphens');
  const fields: Record<string, string> = {
    MERCHANTID: cfg.merchantId,
    APPID: cfg.appId,
    APPNAME: cfg.appName,
    TXNID: txn.txnId,
    TXNDATE: `${pad(txn.date.day)}-${pad(txn.date.month)}-${txn.date.year}`,
    TXNCRNCY: 'NPR',
    TXNAMT: String(txn.amountPaisa),
    REFERENCEID: txn.referenceId,
    REMARKS: txn.remarks,
    PARTICULARS: txn.particulars,
  };
  fields.TOKEN = signRsaSha256(paymentMessage(fields), cfg.privateKeyPem);
  return { url: `${cfg.baseUrl}/connectipswebgw/loginpage`, fields };
}

export function buildValidationRequest(cfg: ConnectIpsConfig, txnId: string, amountPaisa: number) {
  return {
    url: `${cfg.baseUrl}/connectipswebws/api/creditor/validatetxn`,
    authorization: `Basic ${Buffer.from(`${cfg.appId}:${cfg.appPassword}`).toString('base64')}`,
    body: {
      merchantId: Number.isNaN(Number(cfg.merchantId)) ? cfg.merchantId : Number(cfg.merchantId),
      appId: cfg.appId,
      referenceId: txnId,
      txnAmt: amountPaisa,
      token: signRsaSha256(validationMessage(cfg.merchantId, cfg.appId, txnId, amountPaisa), cfg.privateKeyPem),
    },
  };
}

/** Reads the gateway's answer defensively: anything that is not an explicit success is not a success. */
export function parseValidation(json: unknown): ValidationResult {
  const raw = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  const status = String(raw.status ?? '').toUpperCase();
  const amount = Number(raw.txnAmt);
  return {
    status: status === 'SUCCESS' ? 'SUCCESS' : status === 'FAILED' || status === 'ERROR' ? 'FAILED' : 'PENDING',
    amountPaisa: Number.isInteger(amount) ? amount : null,
    providerRef: raw.referenceId != null ? String(raw.referenceId) : null,
    raw,
  };
}

/** Server-to-server transport, so tests and the simulator can stand in for the network. */
export interface ConnectIpsTransport {
  validate(req: ReturnType<typeof buildValidationRequest>): Promise<unknown>;
}

export class HttpConnectIpsTransport implements ConnectIpsTransport {
  async validate(req: ReturnType<typeof buildValidationRequest>): Promise<unknown> {
    const res = await fetch(req.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: req.authorization },
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`ConnectIPS validation responded ${res.status}`);
    return res.json();
  }
}
