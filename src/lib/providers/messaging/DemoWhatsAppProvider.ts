import { v4 as uuidv4 } from 'uuid';
import {
  MessageResult,
  MessageStatus,
  MessagingProvider,
  SendDocumentOptions,
} from './MessagingProvider';

// Simulates WhatsApp delivery behavior for demo purposes.
// - 85% success rate
// - ~15% intentional failures (phone format errors, timeout simulation)
// - Random delivery delay between 500ms and 3000ms
// - Tracks message statuses in memory

const messageStore = new Map<
  string,
  { status: MessageStatus; createdAt: Date; to: string }
>();

const FAILURE_RATE = 0.12; // ~12% of messages fail intentionally

function simulateFailure(): boolean {
  return Math.random() < FAILURE_RATE;
}

function randomDelay(minMs: number, maxMs: number): Promise<void> {
  const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DemoWhatsAppProvider implements MessagingProvider {
  async sendTextMessage(to: string, body: string): Promise<MessageResult> {
    await randomDelay(300, 1500);

    if (simulateFailure()) {
      const reasons = [
        'Recipient phone number is not registered on WhatsApp',
        'Message delivery timeout',
        'Rate limit exceeded',
        'Invalid phone number format',
      ];
      const reason = reasons[Math.floor(Math.random() * reasons.length)];
      return { success: false, error: `[DEMO] ${reason}` };
    }

    const externalId = `demo_${uuidv4()}`;
    messageStore.set(externalId, {
      status: 'sent',
      createdAt: new Date(),
      to,
    });

    // Simulate delivery update after a short delay (in background)
    setTimeout(() => {
      const msg = messageStore.get(externalId);
      if (msg) {
        msg.status = 'delivered';
      }
    }, Math.floor(Math.random() * 3000) + 2000);

    console.log(`[DEMO] Text message sent to ${to}: "${body.substring(0, 60)}..."`);
    return { success: true, externalId };
  }

  async sendDocumentMessage(options: SendDocumentOptions): Promise<MessageResult> {
    await randomDelay(500, 2000);

    if (simulateFailure()) {
      const reasons = [
        'Document upload failed',
        'File size exceeds limit',
        'Recipient unreachable',
      ];
      const reason = reasons[Math.floor(Math.random() * reasons.length)];
      return { success: false, error: `[DEMO] ${reason}` };
    }

    const externalId = `demo_doc_${uuidv4()}`;
    messageStore.set(externalId, {
      status: 'sent',
      createdAt: new Date(),
      to: options.to,
    });

    // Simulate delivery update
    setTimeout(() => {
      const msg = messageStore.get(externalId);
      if (msg) {
        msg.status = 'delivered';
      }
    }, Math.floor(Math.random() * 4000) + 2000);

    console.log(
      `[DEMO] Document "${options.filename}" sent to ${options.to}: "${options.caption?.substring(0, 40)}..."`
    );
    return { success: true, externalId };
  }

  async getMessageStatus(externalId: string): Promise<MessageStatus> {
    const msg = messageStore.get(externalId);
    if (!msg) return 'pending';
    return msg.status;
  }
}
