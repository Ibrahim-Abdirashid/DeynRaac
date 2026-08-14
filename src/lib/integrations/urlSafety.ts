import { ConnectorError } from './types';

export function normalizeRemoteBaseUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new ConnectorError('The integration URL is invalid', 'CONFIGURATION');
  }
  const isDevLocal = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !isDevLocal) {
    throw new ConnectorError('Cloud integrations must use HTTPS; use DeynRaac Bridge for private ERP servers', 'CONFIGURATION');
  }
  if (url.username || url.password) throw new ConnectorError('Credentials must not be embedded in the URL', 'CONFIGURATION');
  return url.origin;
}
