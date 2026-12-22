import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client, S3ClientConfig } from '@aws-sdk/client-s3';
import type { Env } from '../config/env';
import { assertStorageKey, BlobStore } from './blob-store';

export interface S3Options {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Empty for AWS; the base URL of MinIO, Cloudflare R2, DigitalOcean Spaces and the like. */
  endpoint?: string;
  /** endpoint/bucket/key instead of bucket.endpoint/key. */
  forcePathStyle: boolean;
  serverSideEncryption: 'AES256' | 'aws:kms' | 'none';
  kmsKeyId?: string;
}

export function s3OptionsFromEnv(env: Env): S3Options {
  // Validated in config/env.ts; repeated here so the driver cannot be built half-configured.
  if (!env.S3_BUCKET || !env.S3_REGION || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) throw new Error('S3 storage is not configured');
  return {
    bucket: env.S3_BUCKET,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: env.S3_FORCE_PATH_STYLE ? env.S3_FORCE_PATH_STYLE === 'true' : !!env.S3_ENDPOINT,
    serverSideEncryption: env.S3_SERVER_SIDE_ENCRYPTION,
    kmsKeyId: env.S3_KMS_KEY_ID,
  };
}

export function s3ClientConfig(opts: S3Options): S3ClientConfig {
  return {
    region: opts.region,
    credentials: { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey },
    forcePathStyle: opts.forcePathStyle,
    ...(opts.endpoint
      ? {
          endpoint: opts.endpoint,
          // Newer SDKs add a CRC32 checksum to every upload by default, which several
          // S3-compatible stores reject. Send one only where the operation requires it.
          requestChecksumCalculation: 'WHEN_REQUIRED' as const,
          responseChecksumValidation: 'WHEN_REQUIRED' as const,
        }
      : {}),
  };
}

/**
 * Files in an S3-compatible bucket. Object keys are the same server-generated keys the local
 * driver uses (`purpose/<32 hex>.<ext>`), so moving between drivers is a plain copy.
 *
 * Every object is written private; nothing is ever read by the public from the bucket itself.
 * Downloads go through the API, which applies the same access rules as for local files.
 */
export class S3BlobStore implements BlobStore {
  readonly client: S3Client;

  constructor(
    private readonly opts: S3Options,
    client?: S3Client,
  ) {
    this.client = client ?? new S3Client(s3ClientConfig(opts));
  }

  async put(key: string, data: Buffer, mime: string): Promise<void> {
    assertStorageKey(key);
    const sse = this.opts.serverSideEncryption;
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.opts.bucket,
        Key: key,
        Body: data,
        ContentLength: data.length,
        ContentType: mime,
        ACL: 'private',
        ...(sse === 'none' ? {} : { ServerSideEncryption: sse }),
        ...(sse === 'aws:kms' && this.opts.kmsKeyId ? { SSEKMSKeyId: this.opts.kmsKeyId } : {}),
      }),
    );
  }

  async get(key: string): Promise<Buffer> {
    assertStorageKey(key);
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.opts.bucket, Key: key }));
    if (!res.Body) throw new Error('Stored object has no body');
    return Buffer.from(await res.Body.transformToByteArray());
  }

  /** Deleting an object that is already gone succeeds, as with the local driver. */
  async remove(key: string): Promise<void> {
    assertStorageKey(key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.opts.bucket, Key: key }));
  }
}
