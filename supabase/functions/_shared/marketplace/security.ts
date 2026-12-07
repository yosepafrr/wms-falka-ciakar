import { tokenSchema, type Tokens } from './contracts.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const bytesFromBase64 = (value: string) =>
  Uint8Array.from(atob(value), (character) => character.charCodeAt(0));

export async function sha256(value: string): Promise<string> {
  return hex(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', encoder.encode(value)),
    ),
  );
}

async function hmacKey(secret: string) {
  return await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function signHex(secret: string, input: string): Promise<string> {
  return hex(
    new Uint8Array(
      await crypto.subtle.sign(
        'HMAC',
        await hmacKey(secret),
        encoder.encode(input),
      ),
    ),
  );
}

export async function verifyHex(
  secret: string,
  input: string,
  signature: string,
): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  const bytes = Uint8Array.from(signature.match(/../g) ?? [], (value) =>
    Number.parseInt(value, 16),
  );
  return await crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret),
    bytes,
    encoder.encode(input),
  );
}

export async function validInternalSecret(
  request: Request,
  envName: string,
): Promise<boolean> {
  const provided = request.headers.get('x-wms-secret') ?? '';
  const secret = requiredEnv(envName);
  if (secret.length < 32)
    throw new Error('Internal secret must have at least 32 characters.');
  return await verifyHex(
    secret,
    'marketplace-internal-request',
    await signHex(provided || '-', 'marketplace-internal-request'),
  );
}

async function encryptionKey() {
  const bytes = bytesFromBase64(requiredEnv('MARKETPLACE_TOKEN_KEY'));
  if (bytes.length !== 32) throw new Error('Token key must contain 32 bytes.');
  return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function sealTokens(
  tokens: Tokens,
  identity: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(identity) },
    await encryptionKey(),
    encoder.encode(JSON.stringify(tokens)),
  );
  return `${base64(iv)}.${base64(new Uint8Array(encrypted))}`;
}

export async function openTokens(
  value: string,
  identity: string,
): Promise<Tokens> {
  const [iv, encrypted] = value.split('.');
  if (!iv || !encrypted) throw new Error('Stored token envelope is invalid.');
  const decrypted = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: bytesFromBase64(iv),
      additionalData: encoder.encode(identity),
    },
    await encryptionKey(),
    bytesFromBase64(encrypted),
  );
  return tokenSchema.parse(JSON.parse(decoder.decode(decrypted)));
}

export class BodyTooLarge extends Error {}

export async function readWebhookBody(request: Request): Promise<string> {
  const limit = 64 * 1024;
  if (Number(request.headers.get('content-length')) > limit)
    throw new BodyTooLarge();
  const reader = request.body?.getReader();
  if (!reader) return '';
  const buffer = new Uint8Array(limit);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return decoder.decode(buffer.subarray(0, size));
      if (size + value.byteLength > limit) {
        await reader.cancel();
        throw new BodyTooLarge();
      }
      buffer.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}
