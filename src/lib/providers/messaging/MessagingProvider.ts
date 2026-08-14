// MessagingProvider Interface
// All WhatsApp / SMS / messaging implementations must satisfy this interface.
// Swap providers by changing the factory function — no other code changes needed.

import { DemoWhatsAppProvider } from './DemoWhatsAppProvider';
import { WhatsAppCloudProvider } from './WhatsAppCloudProvider';
import { BaileysWhatsAppProvider } from './BaileysWhatsAppProvider';

export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface MessageResult {
  success: boolean;
  externalId?: string;
  error?: string;
}

export interface SendDocumentOptions {
  to: string;
  body: string;
  document: Buffer;
  filename: string;
  caption?: string;
  customerName?: string;
  month?: string;
  year?: string;
  currency?: string;
  balance?: number;
  sessionId?: string;
}

export interface MessagingProvider {
  /**
   * Send a plain text message.
   */
  sendTextMessage(to: string, body: string): Promise<MessageResult>;

  /**
   * Send a document (PDF) with an accompanying text message.
   */
  sendDocumentMessage(options: SendDocumentOptions): Promise<MessageResult>;

  /**
   * Check the delivery status of a previously sent message.
   */
  getMessageStatus(externalId: string): Promise<MessageStatus>;
}

export function normalizeWhatsAppPhone(value: string): string {
  let digits = value.trim().replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = digits.slice(1);

  // Somali local mobile numbers are commonly stored as 061/063/068/090...
  // or without the leading zero. WhatsApp expects country code + number with
  // digits only.
  if (!digits.startsWith('252') && /^(?:6|7|9)\d{7,8}$/.test(digits)) {
    digits = `252${digits}`;
  }
  if (!/^\d{8,15}$/.test(digits)) {
    throw new Error(`Invalid WhatsApp phone number: ${value}`);
  }
  return digits;
}

/**
 * Factory: returns the appropriate provider based on configuration.
 */
export function getMessagingProvider(): MessagingProvider {
  const isDemoMode = process.env.DEMO_MODE === 'true';
  const provider = process.env.WHATSAPP_PROVIDER ?? 'demo';

  if (isDemoMode || provider === 'demo') {
    return new DemoWhatsAppProvider();
  }

  if (provider === 'cloud') {
    return new WhatsAppCloudProvider(
      process.env.WHATSAPP_TOKEN ?? '',
      process.env.WHATSAPP_PHONE_NUMBER_ID ?? '',
      process.env.WHATSAPP_API_VERSION,
    );
  }

  if (provider === 'baileys') {
    return new BaileysWhatsAppProvider(
      process.env.BAILEYS_SERVICE_URL ?? 'http://whatsapp:3101',
      process.env.BAILEYS_API_TOKEN,
    );
  }

  throw new Error(`Unknown messaging provider: ${provider}`);
}
