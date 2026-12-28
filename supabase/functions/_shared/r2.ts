import { DeleteObjectCommand, PutObjectCommand, S3Client } from 'npm:@aws-sdk/client-s3';
import { getSignedUrl } from 'npm:@aws-sdk/s3-request-presigner';

const R2_MEDIA_ROOTS = new Set(['avatars', 'covers', 'posts', 'thumbnails', 'videos']);

type R2Config = {
  accountId: string;
  bucket: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl: string;
};

function readConfig(): Partial<R2Config> {
  const accountId = (Deno.env.get('R2_ACCOUNT_ID') || '').trim();
  return {
    accountId,
    bucket: (Deno.env.get('R2_BUCKET_NAME') || '').trim(),
    endpoint: (Deno.env.get('R2_ENDPOINT') || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '')).trim().replace(/\/$/, ''),
    accessKeyId: (Deno.env.get('R2_ACCESS_KEY_ID') || '').trim(),
    secretAccessKey: (Deno.env.get('R2_SECRET_ACCESS_KEY') || '').trim(),
    publicUrl: (Deno.env.get('R2_PUBLIC_URL') || '').trim().replace(/\/$/, ''),
  };
}

export function isR2Configured(): boolean {
  const c = readConfig();
  return !!(c.accountId && c.bucket && c.endpoint && c.accessKeyId && c.secretAccessKey && c.publicUrl);
}

function requireConfig(): R2Config {
  const c = readConfig();
  const missing = Object.entries({
    R2_ACCOUNT_ID: c.accountId,
    R2_BUCKET_NAME: c.bucket,
    R2_ENDPOINT: c.endpoint,
    R2_ACCESS_KEY_ID: c.accessKeyId,
    R2_SECRET_ACCESS_KEY: c.secretAccessKey,
    R2_PUBLIC_URL: c.publicUrl,
  }).filter(([, value]) => !value).map(([key]) => key);
  if (missing.length) throw new Error(`Thiếu cấu hình Cloudflare R2: ${missing.join(', ')}. Hãy thêm trong Supabase Edge Function Secrets.`);
  return c as R2Config;
}

function createClient(c: R2Config): S3Client {
  return new S3Client({
    region: 'auto',
    endpoint: c.endpoint,
    credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
  });
}

export function isR2ObjectPath(path: string | null | undefined): boolean {
  const key = String(path || '').replace(/^\/+/, '');
  const root = key.split('/', 1)[0] || '';
  return R2_MEDIA_ROOTS.has(root) && key.split('/').length >= 3;
}

export function r2PublicUrl(path: string): string {
  const c = requireConfig();
  const key = String(path || '').replace(/^\/+/, '');
  if (!isR2ObjectPath(key)) throw new Error('Đường dẫn file R2 không hợp lệ.');
  const encoded = key.split('/').map((part) => encodeURIComponent(part)).join('/');
  return `${c.publicUrl}/${encoded}`;
}

export async function createR2UploadUrl(path: string, contentType: string): Promise<string> {
  const c = requireConfig();
  const key = String(path || '').replace(/^\/+/, '');
  if (!isR2ObjectPath(key)) throw new Error('Đường dẫn tải lên R2 không hợp lệ.');
  const client = createClient(c);
  try {
    return await getSignedUrl(
      client,
      new PutObjectCommand({ Bucket: c.bucket, Key: key, ContentType: contentType }),
      { expiresIn: 900 },
    );
  } finally {
    client.destroy();
  }
}

export async function deleteR2Object(path: string): Promise<void> {
  const c = requireConfig();
  const key = String(path || '').replace(/^\/+/, '');
  if (!isR2ObjectPath(key)) throw new Error('Đường dẫn xóa file R2 không hợp lệ.');
  const client = createClient(c);
  try {
    await client.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: key }));
  } finally {
    client.destroy();
  }
}

export function isR2TournamentPath(path: string | null | undefined, courtCode: string, tournamentId: string): boolean {
  const key = String(path || '');
  return ['covers', 'posts', 'videos'].some((folder) => key.startsWith(`${folder}/tournaments/${courtCode}/${tournamentId}/`));
}
