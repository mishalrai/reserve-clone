import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { BadRequestException } from '@nestjs/common';
import { loadEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { S3BlobStore, S3Options, s3ClientConfig, s3OptionsFromEnv } from './s3.blob-store';
import { createBlobStore, LocalBlobStore, looksAccepted, StorageService } from './storage.service';

const BASE = { DATABASE_URL: 'postgresql://x@localhost/x', JWT_ACCESS_SECRET: 'a'.repeat(40), DATA_ENCRYPTION_KEY: 'b'.repeat(40) };
const S3 = { STORAGE_DRIVER: 's3', S3_REGION: 'ap-south-1', S3_BUCKET: 'sawari-staging-files', S3_ACCESS_KEY_ID: 'AKIAEXAMPLE', S3_SECRET_ACCESS_KEY: 'example-secret-key' };
const KEY = 'document/0123456789abcdef0123456789abcdef.pdf';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const options = (extra: Partial<S3Options> = {}): S3Options => ({
  bucket: 'sawari-staging-files',
  region: 'ap-south-1',
  accessKeyId: 'AKIAEXAMPLE',
  secretAccessKey: 'example-secret-key',
  forcePathStyle: false,
  serverSideEncryption: 'AES256',
  ...extra,
});

/** These tests never reach a network: every command is intercepted at `S3Client.send`. */
describe('S3BlobStore (SDK mocked at the command level; not run against a real bucket)', () => {
  let send: jest.SpyInstance;
  beforeEach(() => {
    send = jest.spyOn(S3Client.prototype, 'send').mockImplementation(async () => ({}));
  });
  afterEach(() => jest.restoreAllMocks());

  it('uploads privately, encrypted at rest, under exactly the key it was given', async () => {
    const store = new S3BlobStore(options());
    const data = Buffer.from('%PDF-1.7 example');
    await store.put(KEY, data, 'application/pdf');
    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0][0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toEqual({
      Bucket: 'sawari-staging-files',
      Key: KEY,
      Body: data,
      ContentLength: data.length,
      ContentType: 'application/pdf',
      ACL: 'private',
      ServerSideEncryption: 'AES256',
    });
  });

  it('the encryption header is configurable: KMS with or without a key, or none', async () => {
    const put = async (extra: Partial<S3Options>) => {
      send.mockClear();
      await new S3BlobStore(options(extra)).put(KEY, Buffer.from('x'), 'image/png');
      return send.mock.calls[0][0].input as Record<string, unknown>;
    };
    expect(await put({ serverSideEncryption: 'aws:kms', kmsKeyId: 'alias/sawari' })).toMatchObject({ ServerSideEncryption: 'aws:kms', SSEKMSKeyId: 'alias/sawari', ACL: 'private' });
    const defaultKey = await put({ serverSideEncryption: 'aws:kms' });
    expect(defaultKey).toMatchObject({ ServerSideEncryption: 'aws:kms' });
    expect(defaultKey).not.toHaveProperty('SSEKMSKeyId');
    const none = await put({ serverSideEncryption: 'none', kmsKeyId: 'ignored' });
    expect(none).not.toHaveProperty('ServerSideEncryption');
    expect(none).not.toHaveProperty('SSEKMSKeyId');
    expect(none).toMatchObject({ ACL: 'private' });
  });

  it('downloads an object as a Buffer and deletes by key', async () => {
    const store = new S3BlobStore(options());
    send.mockImplementationOnce(async () => ({ Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } }));
    const data = await store.get(KEY);
    expect(Buffer.isBuffer(data)).toBe(true);
    expect([...data]).toEqual([1, 2, 3]);
    expect(send.mock.calls[0][0]).toBeInstanceOf(GetObjectCommand);
    expect(send.mock.calls[0][0].input).toEqual({ Bucket: 'sawari-staging-files', Key: KEY });

    await store.remove(KEY);
    expect(send.mock.calls[1][0]).toBeInstanceOf(DeleteObjectCommand);
    expect(send.mock.calls[1][0].input).toEqual({ Bucket: 'sawari-staging-files', Key: KEY });

    send.mockImplementationOnce(async () => ({}));
    await expect(store.get(KEY)).rejects.toThrow('no body');
  });

  it('errors from the store are passed on, not swallowed', async () => {
    send.mockRejectedValueOnce(Object.assign(new Error('Access Denied'), { name: 'AccessDenied' }));
    await expect(new S3BlobStore(options()).put(KEY, Buffer.from('x'), 'image/png')).rejects.toThrow('Access Denied');
  });

  it('refuses any key the server would not have generated, before any request is made', async () => {
    const store = new S3BlobStore(options());
    for (const bad of ['../etc/passwd', 'document/../../x.pdf', '/document/0123456789abcdef0123456789abcdef.pdf', 'document/short.pdf', 'Document/0123456789abcdef0123456789abcdef.pdf', 'a/b/0123456789abcdef0123456789abcdef.pdf', '']) {
      await expect(store.put(bad, Buffer.from('x'), 'image/png')).rejects.toThrow('Invalid storage key');
      await expect(store.get(bad)).rejects.toThrow('Invalid storage key');
      await expect(store.remove(bad)).rejects.toThrow('Invalid storage key');
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('accepts the same keys as the local driver', async () => {
    const local = new LocalBlobStore('./storage-test');
    expect(() => local.get('../outside.pdf')).toThrow('Invalid storage key');
    // A well-formed key gets as far as the disk (and is simply not there).
    await expect(local.get(KEY)).rejects.toThrow(/ENOENT/);
    await expect(new S3BlobStore(options()).remove(KEY)).resolves.toBeUndefined();
  });

  it('client: path-style and relaxed checksums for a custom endpoint, plain AWS otherwise', async () => {
    const minio = new S3BlobStore(options({ endpoint: 'http://127.0.0.1:9000', forcePathStyle: true }));
    expect(minio.client.config.forcePathStyle).toBe(true);
    expect(await minio.client.config.region()).toBe('ap-south-1');
    const endpoint = await minio.client.config.endpoint!();
    expect(`${endpoint.protocol}//${endpoint.hostname}:${endpoint.port}`).toBe('http://127.0.0.1:9000');
    expect(await minio.client.config.credentials()).toMatchObject({ accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'example-secret-key' });
    expect(s3ClientConfig(options({ endpoint: 'http://127.0.0.1:9000' }))).toMatchObject({ requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' });

    const aws = s3ClientConfig(options());
    expect(aws).not.toHaveProperty('endpoint');
    expect(aws).not.toHaveProperty('requestChecksumCalculation');
    expect(aws.forcePathStyle).toBe(false);
  });
});

describe('storage configuration', () => {
  it('local stays the default and needs no S3 settings', () => {
    const env = loadEnv({ ...BASE, S3_ENDPOINT: '', S3_REGION: '', S3_BUCKET: '', S3_ACCESS_KEY_ID: '', S3_SECRET_ACCESS_KEY: '' });
    expect(env.STORAGE_DRIVER).toBe('local');
    expect(env.S3_BUCKET).toBeUndefined();
    expect(createBlobStore(env)).toBeInstanceOf(LocalBlobStore);
  });

  it('STORAGE_DRIVER=s3 requires region, bucket and both keys', () => {
    expect(() => loadEnv({ ...BASE, STORAGE_DRIVER: 's3' })).toThrow(/S3_REGION[\s\S]*S3_BUCKET[\s\S]*S3_ACCESS_KEY_ID[\s\S]*S3_SECRET_ACCESS_KEY/);
    for (const missing of ['S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']) {
      expect(() => loadEnv({ ...BASE, ...S3, [missing]: '' })).toThrow(new RegExp(`${missing}: required when STORAGE_DRIVER=s3`));
    }
    expect(() => loadEnv({ ...BASE, ...S3, S3_BUCKET: 'Not A Bucket' })).toThrow(/S3_BUCKET/);
    expect(() => loadEnv({ ...BASE, ...S3, S3_ENDPOINT: 'not a url' })).toThrow(/S3_ENDPOINT/);
    expect(() => loadEnv({ ...BASE, ...S3, S3_SERVER_SIDE_ENCRYPTION: 'rot13' })).toThrow(/S3_SERVER_SIDE_ENCRYPTION/);
    expect(() => loadEnv({ ...BASE, ...S3, S3_KMS_KEY_ID: 'alias/x' })).toThrow(/S3_KMS_KEY_ID/);
    expect(() => loadEnv({ ...BASE, ...S3, NODE_ENV: 'staging', WEB_ORIGIN: 'https://staging.example.test', S3_ENDPOINT: 'http://minio:9000' })).toThrow(/S3_ENDPOINT: must be https/);
  });

  it('builds the S3 driver from the environment; path-style follows the endpoint unless set', () => {
    const aws = loadEnv({ ...BASE, ...S3 });
    expect(s3OptionsFromEnv(aws)).toEqual({
      bucket: 'sawari-staging-files', region: 'ap-south-1', accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'example-secret-key',
      endpoint: undefined, forcePathStyle: false, serverSideEncryption: 'AES256', kmsKeyId: undefined,
    });
    expect(createBlobStore(aws)).toBeInstanceOf(S3BlobStore);
    expect(s3OptionsFromEnv(loadEnv({ ...BASE, ...S3, S3_ENDPOINT: 'http://127.0.0.1:9000' })).forcePathStyle).toBe(true);
    expect(s3OptionsFromEnv(loadEnv({ ...BASE, ...S3, S3_ENDPOINT: 'https://nyc3.digitaloceanspaces.com', S3_FORCE_PATH_STYLE: 'false' })).forcePathStyle).toBe(false);
    expect(s3OptionsFromEnv(loadEnv({ ...BASE, ...S3, S3_FORCE_PATH_STYLE: 'true', S3_SERVER_SIDE_ENCRYPTION: 'aws:kms', S3_KMS_KEY_ID: 'alias/sawari' }))).toMatchObject({
      forcePathStyle: true, serverSideEncryption: 'aws:kms', kmsKeyId: 'alias/sawari',
    });
    expect(() => s3OptionsFromEnv(loadEnv(BASE))).toThrow('not configured');
  });

  it('the service stores through the S3 driver with a key of the usual shape, and cleans up if the record cannot be written', async () => {
    const send = jest.spyOn(S3Client.prototype, 'send').mockImplementation(async () => ({}));
    const create = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'file1', ...data }));
    const service = new StorageService({ storedFile: { create } } as unknown as PrismaService, loadEnv({ ...BASE, ...S3 }));
    const file = await service.save(PNG, { purpose: 'vehicle', visibility: 'PUBLIC', imagesOnly: true });
    expect(file.key).toMatch(/^vehicle\/[a-f0-9]{32}\.png$/);
    const put = send.mock.calls[0][0] as PutObjectCommand;
    expect(put).toBeInstanceOf(PutObjectCommand);
    expect(put.input).toMatchObject({ Bucket: 'sawari-staging-files', Key: file.key, ContentType: 'image/png', ACL: 'private', ServerSideEncryption: 'AES256' });

    send.mockClear();
    create.mockRejectedValueOnce(new Error('database down'));
    await expect(service.save(PNG, { purpose: 'vehicle', visibility: 'PUBLIC' })).rejects.toThrow('database down');
    expect(send.mock.calls.map((c) => c[0].constructor.name)).toEqual(['PutObjectCommand', 'DeleteObjectCommand']);
    expect((send.mock.calls[1][0] as DeleteObjectCommand).input.Key).toBe((send.mock.calls[0][0] as PutObjectCommand).input.Key);
    send.mockRestore();
  });
});

describe('upload type detection', () => {
  it('a crafted ASF header is refused at once instead of hanging the detector (GHSA-5v7r-6r5c-r473)', async () => {
    const asf = Buffer.concat([Buffer.from([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9]), Buffer.alloc(200)]);
    expect(looksAccepted(asf)).toBe(false);
    const service = new StorageService({} as PrismaService, loadEnv(BASE));
    const started = Date.now();
    await expect(service.save(asf, { purpose: 'document', visibility: 'PRIVATE' })).rejects.toBeInstanceOf(BadRequestException);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('only JPEG, PNG, WebP and PDF beginnings get as far as the detector', () => {
    expect(looksAccepted(PNG)).toBe(true);
    expect(looksAccepted(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe(true);
    expect(looksAccepted(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe(true);
    expect(looksAccepted(Buffer.from('%PDF-1.7'))).toBe(true);
    for (const other of [Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.from('PK\x03\x04'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">'), Buffer.from('GIF89a'), Buffer.alloc(0), Buffer.from([0xff, 0xd8])]) {
      expect(looksAccepted(other)).toBe(false);
    }
  });
});
