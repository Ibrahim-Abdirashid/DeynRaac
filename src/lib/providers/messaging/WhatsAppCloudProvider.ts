// WhatsAppCloudProvider — Placeholder for Meta WhatsApp Cloud API
// Reference: https://developers.facebook.com/docs/whatsapp/cloud-api

import type {
  MessageResult,
  MessageStatus,
  MessagingProvider,
  SendDocumentOptions,
} from './MessagingProvider';
import { normalizeWhatsAppPhone } from './MessagingProvider';

interface CloudApiResponse {
  id?: unknown;
  messages?: Array<{ id?: unknown }>;
  error?: { message?: unknown };
}

export class WhatsAppCloudProvider implements MessagingProvider {
  private readonly token: string;
  private readonly phoneNumberId: string;
  private readonly apiVersion: string;
  private readonly baseUrl: string;

  constructor(token: string, phoneNumberId: string, apiVersion = 'v23.0') {
    if (!token || !phoneNumberId) {
      throw new Error('WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are required for the cloud provider');
    }
    this.token = token;
    this.phoneNumberId = phoneNumberId;
    this.apiVersion = apiVersion;
    this.baseUrl = `https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}`;
  }

  async sendTextMessage(to: string, body: string): Promise<MessageResult> {
    return this.sendMessage({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: normalizeWhatsAppPhone(to),
      type: 'text',
      text: { preview_url: false, body },
    });
  }

  async sendDocumentMessage(options: SendDocumentOptions): Promise<MessageResult> {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('file', new Blob([new Uint8Array(options.document)], { type: 'application/pdf' }), options.filename);
    const upload = await fetch(`${this.baseUrl}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}` },
      body: form,
    });
    const uploadBody = await this.readResponse(upload);
    const mediaId = typeof uploadBody.id === 'string' ? uploadBody.id : undefined;
    if (!upload.ok || !mediaId) return { success: false, error: this.errorMessage(uploadBody, 'Media upload failed') };

    return this.sendMessage({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: normalizeWhatsAppPhone(options.to),
      type: 'document',
      document: {
        id: mediaId,
        filename: options.filename,
        caption: options.caption || options.body,
      },
    });
  }

  async getMessageStatus(externalId: string): Promise<MessageStatus> {
    // Meta delivers sent/delivered/read updates through webhooks. An accepted
    // Cloud API message is considered sent until a webhook updates it.
    return externalId ? 'sent' : 'failed';
  }

  private async sendMessage(payload: Record<string, unknown>): Promise<MessageResult> {
    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await this.readResponse(response);
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const externalId = typeof messages[0]?.id === 'string' ? messages[0].id : undefined;
    return response.ok && externalId
      ? { success: true, externalId }
      : { success: false, error: this.errorMessage(body, 'WhatsApp message send failed') };
  }

  private async readResponse(response: Response): Promise<CloudApiResponse> {
    const body: unknown = await response.json().catch(() => null);
    return body && typeof body === 'object'
      ? body as CloudApiResponse
      : { error: { message: `HTTP ${response.status}` } };
  }

  private errorMessage(body: CloudApiResponse, fallback: string): string {
    return typeof body.error?.message === 'string' ? body.error.message : fallback;
  }
}
