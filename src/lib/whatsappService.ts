import 'server-only';

const serviceUrl = () => (process.env.BAILEYS_SERVICE_URL ?? 'http://whatsapp:3101').replace(/\/$/, '');

export async function callWhatsAppService(path: string, init?: RequestInit): Promise<Response> {
  const token = process.env.BAILEYS_API_TOKEN;
  return fetch(`${serviceUrl()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
}
