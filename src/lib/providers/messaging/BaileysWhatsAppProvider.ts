import type { MessageResult, MessageStatus, MessagingProvider, SendDocumentOptions } from './MessagingProvider';
import { normalizeWhatsAppPhone } from './MessagingProvider';

interface BaileysDispatchResult {
  success?: boolean;
  error?: string;
  results?: Array<{ success?: boolean; messageId?: string | null; error?: string }>;
}

export class BaileysWhatsAppProvider implements MessagingProvider {
  constructor(private readonly serviceUrl: string, private readonly token?: string) {
    if (!serviceUrl) throw new Error('BAILEYS_SERVICE_URL is required for the baileys provider');
  }

  async sendTextMessage(): Promise<MessageResult> {
    return { success: false, error: 'Baileys dispatch requires a statement PDF' };
  }

  async sendDocumentMessage(options: SendDocumentOptions): Promise<MessageResult> {
    const now = new Date();
    const response = await fetch(`${this.serviceUrl.replace(/\/$/, '')}/api/send-bulk-statements`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify({
        sessionId: options.sessionId,
        customers: [{
          phone: normalizeWhatsAppPhone(options.to),
          name: options.customerName || 'Customer',
          month: options.month || now.toLocaleString('en-US', { month: 'long' }),
          year: options.year || String(now.getFullYear()),
          currency: options.currency || 'USD',
          balance: options.balance ?? 0,
          pdfBase64: options.document.toString('base64'),
          pdfFilename: options.filename,
          message: options.caption || options.body,
        }],
      }),
      signal: AbortSignal.timeout(60000),
    });
    const body = await response.json().catch(() => null) as BaileysDispatchResult | null;
    const result = body?.results?.[0];
    return response.ok && result?.success
      ? { success: true, externalId: result.messageId || undefined }
      : { success: false, error: result?.error || body?.error || `Baileys service returned HTTP ${response.status}` };
  }

  async getMessageStatus(externalId: string): Promise<MessageStatus> {
    return externalId ? 'sent' : 'failed';
  }
}
