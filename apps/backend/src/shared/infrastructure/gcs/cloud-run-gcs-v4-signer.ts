import { createHash } from 'node:crypto';
import { fetchWithTimeout, readResponse, readResponseText } from './cloud-run-gcs-http';

const METADATA_BASE_URL = 'http://metadata.google.internal/computeMetadata/v1';
const IAM_CREDENTIALS_BASE_URL =
  'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts';
const STORAGE_HOST = 'storage.googleapis.com';
const METADATA_HEADERS = { 'Metadata-Flavor': 'Google' };

type MetadataTokenResponse = {
  access_token: string;
};

type SignBlobResponse = {
  signedBlob: string;
};

export class CloudRunGcsV4Signer {
  async getSignedUrl(
    bucketName: string,
    storagePath: string,
    method: 'GET' | 'PUT',
    expiresAt: Date,
    contentType?: string,
    extensionHeaders?: Record<string, string>,
  ): Promise<string> {
    const [serviceAccountEmail, accessToken] = await Promise.all([
      this.getMetadataText('instance/service-accounts/default/email'),
      this.getAccessToken(),
    ]);
    const { query, canonicalUri, stringToSign } = this.buildSignatureInputs(
      bucketName,
      storagePath,
      method,
      expiresAt,
      contentType,
      serviceAccountEmail,
      extensionHeaders,
    );
    const signedBlob = await this.signBlob(serviceAccountEmail, accessToken, stringToSign);
    const signature = Buffer.from(signedBlob, 'base64').toString('hex');

    return `https://${STORAGE_HOST}${canonicalUri}?${query}&X-Goog-Signature=${signature}`;
  }

  private buildSignatureInputs(
    bucketName: string,
    storagePath: string,
    method: 'GET' | 'PUT',
    expiresAt: Date,
    contentType: string | undefined,
    serviceAccountEmail: string,
    extensionHeaders: Record<string, string> | undefined,
  ): { query: string; canonicalUri: string; stringToSign: string } {
    const accessibleAt = new Date();
    const isoDate = formatIsoDate(accessibleAt);
    const date = isoDate.slice(0, 8);
    const credentialScope = `${date}/auto/storage/goog4_request`;
    const canonicalUri = `/${encodePathSegment(bucketName)}/${encodeStoragePath(storagePath)}`;
    const { canonicalHeaders, signedHeaders } = buildCanonicalHeaders(
      contentType,
      extensionHeaders,
    );
    const expiresInSeconds = Math.floor((expiresAt.getTime() - accessibleAt.getTime()) / 1000);
    const query = buildQueryString(
      serviceAccountEmail,
      credentialScope,
      isoDate,
      expiresInSeconds,
      signedHeaders,
    );
    const stringToSign = buildStringToSign(
      [method, canonicalUri, query, canonicalHeaders, signedHeaders, 'UNSIGNED-PAYLOAD'],
      isoDate,
      credentialScope,
    );
    return { query, canonicalUri, stringToSign };
  }

  private async getAccessToken(): Promise<string> {
    const response = await fetchWithTimeout(
      `${METADATA_BASE_URL}/instance/service-accounts/default/token`,
      { headers: METADATA_HEADERS },
      'metadata token request',
    );
    const body = await readResponse<MetadataTokenResponse>(response, 'metadata token');
    return body.access_token;
  }

  private async getMetadataText(path: string): Promise<string> {
    const response = await fetchWithTimeout(
      `${METADATA_BASE_URL}/${path}`,
      { headers: METADATA_HEADERS },
      'metadata request',
    );
    return readResponseText(response, 'metadata value');
  }

  private async signBlob(email: string, accessToken: string, payload: string): Promise<string> {
    const response = await fetchWithTimeout(
      `${IAM_CREDENTIALS_BASE_URL}/${encodePathSegment(email)}:signBlob`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ payload: Buffer.from(payload).toString('base64') }),
      },
      'IAM signBlob request',
    );
    const body = await readResponse<SignBlobResponse>(response, 'IAM signBlob');
    return body.signedBlob;
  }
}

// V4 canonical headers: lower-cased names sorted alphabetically, values trimmed. `host` and the
// optional `content-type` are always signed; every extension header (for example
// `x-goog-if-generation-match`) is signed too, so the client must send exactly those values.
function buildCanonicalHeaders(
  contentType: string | undefined,
  extensionHeaders: Record<string, string> | undefined,
): {
  canonicalHeaders: string;
  signedHeaders: string;
} {
  const headers = new Map<string, string>([['host', STORAGE_HOST]]);
  if (contentType) headers.set('content-type', contentType);
  for (const [name, value] of Object.entries(extensionHeaders ?? {})) {
    headers.set(name.toLowerCase(), value.trim());
  }
  const names = [...headers.keys()].sort();
  return {
    canonicalHeaders: names.map((name) => `${name}:${headers.get(name)}\n`).join(''),
    signedHeaders: names.join(';'),
  };
}

function buildQueryString(
  serviceAccountEmail: string,
  credentialScope: string,
  isoDate: string,
  expiresInSeconds: number,
  signedHeaders: string,
): string {
  return [
    ['X-Goog-Algorithm', 'GOOG4-RSA-SHA256'],
    ['X-Goog-Credential', `${serviceAccountEmail}/${credentialScope}`],
    ['X-Goog-Date', isoDate],
    ['X-Goog-Expires', String(expiresInSeconds)],
    ['X-Goog-SignedHeaders', signedHeaders],
  ]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${encodeQueryValue(key)}=${encodeQueryValue(value)}`)
    .join('&');
}

function buildStringToSign(
  canonicalRequestParts: string[],
  isoDate: string,
  credentialScope: string,
): string {
  return [
    'GOOG4-RSA-SHA256',
    isoDate,
    credentialScope,
    sha256(canonicalRequestParts.join('\n')),
  ].join('\n');
}

function formatIsoDate(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function encodeStoragePath(path: string): string {
  return path.split('/').map(encodePathSegment).join('/');
}

function encodePathSegment(value: string): string {
  return encodeQueryValue(value);
}

function encodeQueryValue(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    // eslint-disable-next-line no-restricted-syntax -- percent-encoding a URL character, not a LIKE pattern
    (character) => `%${character.codePointAt(0)?.toString(16).toUpperCase()}`,
  );
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
