import { generateKeyPairSync } from 'crypto';
import { buildPaymentForm, buildValidationRequest, parseValidation, paymentMessage, validationMessage, verifyRsaSha256 } from './connectips';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const cfg = {
  baseUrl: 'https://uat.connectips.com',
  merchantId: '550',
  appId: 'MER-550-APP-1',
  appName: 'Sawari',
  appPassword: 'secret',
  privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
};
const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const txn = { txnId: 'T123456789012345', date: { day: 5, month: 1, year: 2027 }, amountPaisa: 900_000, referenceId: 'SW-ABCDEFGHJK', remarks: 'Booking', particulars: 'SW-ABCDEFGHJK' };

describe('ConnectIPS request building', () => {
  it('builds the gateway form with the documented fields and a verifiable signature', () => {
    const { url, fields } = buildPaymentForm(cfg, txn);
    expect(url).toBe('https://uat.connectips.com/connectipswebgw/loginpage');
    expect(fields).toMatchObject({ MERCHANTID: '550', APPID: 'MER-550-APP-1', APPNAME: 'Sawari', TXNID: 'T123456789012345', TXNDATE: '05-01-2027', TXNCRNCY: 'NPR', TXNAMT: '900000', REFERENCEID: 'SW-ABCDEFGHJK' });
    expect(paymentMessage(fields)).toBe(
      'MERCHANTID=550,APPID=MER-550-APP-1,APPNAME=Sawari,TXNID=T123456789012345,TXNDATE=05-01-2027,TXNCRNCY=NPR,TXNAMT=900000,REFERENCEID=SW-ABCDEFGHJK,REMARKS=Booking,PARTICULARS=SW-ABCDEFGHJK,TOKEN=TOKEN',
    );
    expect(verifyRsaSha256(paymentMessage(fields), fields.TOKEN, pub)).toBe(true);
  });

  it('a changed amount no longer matches the signature', () => {
    const { fields } = buildPaymentForm(cfg, txn);
    expect(verifyRsaSha256(paymentMessage({ ...fields, TXNAMT: '1' }), fields.TOKEN, pub)).toBe(false);
  });

  it('refuses invalid amounts and transaction ids', () => {
    expect(() => buildPaymentForm(cfg, { ...txn, amountPaisa: 0 })).toThrow();
    expect(() => buildPaymentForm(cfg, { ...txn, amountPaisa: 10.5 })).toThrow();
    expect(() => buildPaymentForm(cfg, { ...txn, txnId: 'x'.repeat(21) })).toThrow();
    expect(() => buildPaymentForm(cfg, { ...txn, txnId: 'bad id' })).toThrow();
  });

  it('builds the validation call with basic auth and a signed token', () => {
    const req = buildValidationRequest(cfg, txn.txnId, txn.amountPaisa);
    expect(req.url).toBe('https://uat.connectips.com/connectipswebws/api/creditor/validatetxn');
    expect(Buffer.from(req.authorization.replace('Basic ', ''), 'base64').toString()).toBe('MER-550-APP-1:secret');
    expect(req.body).toMatchObject({ merchantId: 550, appId: 'MER-550-APP-1', referenceId: txn.txnId, txnAmt: 900_000 });
    expect(verifyRsaSha256(validationMessage('550', 'MER-550-APP-1', txn.txnId, 900_000), req.body.token, pub)).toBe(true);
  });
});

describe('ConnectIPS validation parsing', () => {
  it('only an explicit SUCCESS is a success', () => {
    expect(parseValidation({ status: 'SUCCESS', txnAmt: 900000, referenceId: 'T1' })).toMatchObject({ status: 'SUCCESS', amountPaisa: 900_000, providerRef: 'T1' });
    expect(parseValidation({ status: 'success', txnAmt: '900000' }).status).toBe('SUCCESS');
    expect(parseValidation({ status: 'FAILED' }).status).toBe('FAILED');
    expect(parseValidation({ status: 'ERROR' }).status).toBe('FAILED');
    expect(parseValidation({ status: 'SUCCESSFUL' }).status).toBe('PENDING');
    expect(parseValidation({}).status).toBe('PENDING');
    expect(parseValidation(null).status).toBe('PENDING');
    expect(parseValidation('SUCCESS').status).toBe('PENDING');
  });

  it('treats a missing or fractional amount as unknown', () => {
    expect(parseValidation({ status: 'SUCCESS' }).amountPaisa).toBeNull();
    expect(parseValidation({ status: 'SUCCESS', txnAmt: 10.5 }).amountPaisa).toBeNull();
  });
});
