import express from 'express';
import QRCode from 'qrcode-terminal';
import pino from 'pino';
import { Boom } from '@hapi/boom';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const PORT = Number(process.env.PORT || 3101);
const AUTH_ROOT = path.resolve(process.env.BAILEYS_AUTH_DIR || 'sessions');
const API_TOKEN = process.env.BAILEYS_API_TOKEN || '';
const MAX_PDF_BYTES = Number(process.env.MAX_PDF_BYTES || 15 * 1024 * 1024);
const SEND_DELAY_MS = Number(process.env.SEND_DELAY_MS || 750);
const logger = pino({ level: process.env.LOG_LEVEL || 'info' });

if (process.env.NODE_ENV === 'production' && !API_TOKEN) {
  throw new Error('BAILEYS_API_TOKEN is required when NODE_ENV=production');
}

const sessions = new Map();
const require = createRequire(import.meta.url);
const QRCodeGenerator = require('qrcode-terminal/vendor/QRCode');
const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');

function validSessionId(value) {
  const sessionId = String(value || '');
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(sessionId)) throw new Error('Invalid session ID');
  return sessionId;
}

function getSession(sessionId) {
  return sessions.get(validSessionId(sessionId));
}

function getOrCreateSession(sessionId, identifier = '') {
  const safeId = validSessionId(sessionId);
  let entry = sessions.get(safeId);
  if (!entry) {
    entry = {
      id: safeId,
      identifier,
      authDir: path.join(AUTH_ROOT, safeId),
      socket: null,
      status: 'disconnected',
      qr: null,
      connecting: false,
      reconnectTimer: null,
      disconnecting: false,
    };
    sessions.set(safeId, entry);
  } else if (identifier) {
    entry.identifier = identifier;
  }
  return entry;
}

function qrMatrix(value) {
  const code = new QRCodeGenerator(-1, QRErrorCorrectLevel.L);
  code.addData(value);
  code.make();
  return code.modules;
}

function normalizePhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (!digits.startsWith('252') && /^(?:6|7|9)\d{7,8}$/.test(digits)) digits = `252${digits}`;
  if (!/^\d{8,15}$/.test(digits)) throw new Error(`Invalid WhatsApp phone: ${value}`);
  return digits;
}

function scheduleReconnect(entry) {
  if (entry.disconnecting || entry.reconnectTimer) return;
  entry.reconnectTimer = setTimeout(() => {
    entry.reconnectTimer = null;
    void connectWhatsApp(entry.id);
  }, 3000);
}

function scheduleFreshPairing(entry) {
  if (entry.disconnecting || entry.reconnectTimer) return;
  entry.reconnectTimer = setTimeout(async () => {
    entry.reconnectTimer = null;
    try {
      await fs.promises.rm(entry.authDir, { recursive: true, force: true });
      console.log(`[WhatsApp:${entry.id}] removed invalid auth; starting fresh pairing`);
      await connectWhatsApp(entry.id, entry.identifier);
    } catch (error) {
      entry.status = 'disconnected';
      entry.connecting = false;
      console.error(`[WhatsApp:${entry.id}] failed to reset invalid auth`, error);
    }
  }, 500);
}

async function connectWhatsApp(sessionId, identifier = '') {
  const entry = getOrCreateSession(sessionId, identifier);
  if (entry.connecting || entry.status === 'connected') return entry;
  entry.disconnecting = false;
  entry.connecting = true;
  entry.status = 'connecting';
  entry.qr = null;
  fs.mkdirSync(entry.authDir, { recursive: true });
  console.log(`[WhatsApp:${entry.id}] connecting`);

  try {
    const { state, saveCreds } = await useMultiFileAuthState(entry.authDir);
    const { version } = await fetchLatestBaileysVersion();
    const nextSocket = makeWASocket({
      version,
      auth: state,
      printQRInTerminal: false,
      logger: logger.child({ module: 'baileys' }),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      browser: ['DeynRaac', 'Chrome', '1.0.0'],
    });
    entry.socket = nextSocket;

    nextSocket.ev.on('creds.update', saveCreds);
    nextSocket.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (entry.disconnecting || (entry.socket && entry.socket !== nextSocket)) return;
      if (qr) {
        entry.qr = qr;
        entry.status = 'qr';
        console.log(`[WhatsApp:${entry.id}] Scan this QR code:`);
        QRCode.generate(qr, { small: true });
      }
      if (connection === 'connecting') {
        entry.status = entry.qr ? 'qr' : 'connecting';
        console.log(`[WhatsApp:${entry.id}] connecting`);
      }
      if (connection === 'open') {
        entry.status = 'connected';
        entry.qr = null;
        entry.connecting = false;
        console.log(`[WhatsApp:${entry.id}] open`);
      }
      if (connection === 'close') {
        entry.status = 'disconnected';
        entry.connecting = false;
        const statusCode = new Boom(lastDisconnect?.error).output.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        console.log(`[WhatsApp:${entry.id}] close (status=${statusCode}, reconnect=${!loggedOut && !entry.disconnecting})`);
        if (entry.socket === nextSocket) entry.socket = null;
        if (loggedOut && !entry.disconnecting) {
          // A 401/device_removed credential set can never reconnect. Remove it
          // and immediately start an unauthenticated socket so a new QR appears.
          scheduleFreshPairing(entry);
        } else if (!entry.disconnecting) {
          scheduleReconnect(entry);
        }
      }
    });
  } catch (error) {
    entry.connecting = false;
    entry.status = 'disconnected';
    console.error(`[WhatsApp:${entry.id}] connection failed`, error);
    scheduleReconnect(entry);
  }
  return entry;
}

async function disconnectWhatsApp(sessionId) {
  const safeId = validSessionId(sessionId);
  const entry = sessions.get(safeId);
  const authDir = entry?.authDir || path.join(AUTH_ROOT, safeId);

  if (entry) {
    entry.disconnecting = true;
    entry.connecting = false;
    entry.status = 'disconnecting';
    entry.qr = null;
    if (entry.reconnectTimer) {
      clearTimeout(entry.reconnectTimer);
      entry.reconnectTimer = null;
    }

    const activeSocket = entry.socket;
    entry.socket = null;
    if (activeSocket) {
      try {
        await activeSocket.logout();
      } catch (error) {
        console.warn(`[WhatsApp:${safeId}] logout failed; closing socket locally`, error);
        try {
          activeSocket.end(new Error('Session disconnected by user'));
        } catch {
          // The socket may already have closed while logout was attempted.
        }
      }
    }
  }

  await fs.promises.rm(authDir, { recursive: true, force: true });
  sessions.delete(safeId);
  console.log(`[WhatsApp:${safeId}] unlinked and deleted ${authDir}`);
  return Boolean(entry);
}

function requireToken(req, res, next) {
  if (!API_TOKEN || req.get('authorization') === `Bearer ${API_TOKEN}`) return next();
  return res.status(401).json({ error: 'Unauthorized' });
}

function assertAllowedPdfUrl(rawUrl) {
  const url = new URL(rawUrl);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('pdfUrl must use HTTP or HTTPS');
  const allowedOrigins = (process.env.PDF_ALLOWED_ORIGINS || '').split(',').map((item) => item.trim()).filter(Boolean);
  if (allowedOrigins.length && !allowedOrigins.includes(url.origin)) throw new Error(`PDF origin is not allowed: ${url.origin}`);
  return url;
}

async function loadPdf(customer) {
  if (customer.pdfBase64) return Buffer.from(customer.pdfBase64, 'base64');
  if (!customer.pdfUrl) throw new Error('pdfUrl or pdfBase64 is required');
  const url = assertAllowedPdfUrl(customer.pdfUrl);
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`PDF download failed with HTTP ${response.status}`);
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > MAX_PDF_BYTES) throw new Error('PDF exceeds configured size limit');
  const pdf = Buffer.from(await response.arrayBuffer());
  if (pdf.length > MAX_PDF_BYTES) throw new Error('PDF exceeds configured size limit');
  if (!pdf.subarray(0, 4).equals(Buffer.from('%PDF'))) throw new Error('Downloaded document is not a PDF');
  return pdf;
}

function captionFor(customer) {
  return [
    `Dear ${customer.name},`,
    '',
    `Your account statement for ${customer.month} ${customer.year} is ready.`,
    `Outstanding Balance: ${customer.currency} ${Number(customer.balance).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
    '',
    'Please review the attached statement. Thank you.',
  ].join('\n');
}

async function sendCustomerStatement(entry, customer) {
  if (!entry?.socket || entry.status !== 'connected') throw new Error(`WhatsApp session ${entry?.id || 'unknown'} is not connected`);
  const phone = normalizePhone(customer.phone);
  const pdf = await loadPdf(customer);
  const result = await entry.socket.sendMessage(`${phone}@s.whatsapp.net`, {
    document: pdf,
    mimetype: 'application/pdf',
    fileName: customer.pdfFilename || `Statement_${customer.month}_${customer.year}.pdf`,
    caption: customer.message || captionFor(customer),
  });
  return { phone, success: true, messageId: result?.key?.id || null };
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));

app.get('/health', (_req, res) => res.json({ ok: true, sessions: sessions.size }));

app.post('/api/sessions/connect', requireToken, async (req, res) => {
  try {
    const sessionId = validSessionId(req.body?.sessionId);
    const entry = await connectWhatsApp(sessionId, String(req.body?.identifier || '').slice(0, 100));
    return res.status(202).json({ sessionId, status: entry.status, connected: entry.status === 'connected' });
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to connect session' });
  }
});

app.get('/api/sessions/:sessionId/status', requireToken, (req, res) => {
  try {
    const sessionId = validSessionId(req.params.sessionId);
    const entry = getSession(sessionId);
    return res.json({
      sessionId,
      identifier: entry?.identifier || null,
      status: entry?.status || 'disconnected',
      connected: entry?.status === 'connected',
    });
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid session' });
  }
});

app.get('/api/sessions/:sessionId/qr', requireToken, (req, res) => {
  try {
    const sessionId = validSessionId(req.params.sessionId);
    const entry = getSession(sessionId);
    return res.json({
      sessionId,
      status: entry?.status || 'disconnected',
      qr: entry?.qr || null,
      matrix: entry?.qr ? qrMatrix(entry.qr) : null,
    });
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid session' });
  }
});

app.delete('/api/sessions/:sessionId', requireToken, async (req, res) => {
  try {
    const sessionId = validSessionId(req.params.sessionId);
    const disconnected = await disconnectWhatsApp(sessionId);
    return res.json({ success: true, sessionId, disconnected, status: 'disconnected', connected: false });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to disconnect session' });
  }
});

app.post('/api/send-bulk-statements', requireToken, async (req, res) => {
  let entry;
  try {
    entry = getSession(req.body?.sessionId);
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid session' });
  }
  if (!entry) return res.status(409).json({ error: 'WhatsApp session is not initialized. Connect it from the dashboard first.' });
  const customers = req.body?.customers;
  if (!Array.isArray(customers) || customers.length === 0) {
    return res.status(400).json({ error: 'customers must be a non-empty array' });
  }
  if (customers.length > 500) return res.status(400).json({ error: 'A maximum of 500 customers is allowed per request' });

  const results = [];
  for (const customer of customers) {
    try {
      results.push(await sendCustomerStatement(entry, customer));
    } catch (error) {
      results.push({ phone: String(customer?.phone || ''), success: false, error: error instanceof Error ? error.message : 'Send failed' });
    }
    if (SEND_DELAY_MS > 0) await new Promise((resolve) => setTimeout(resolve, SEND_DELAY_MS));
  }

  const sent = results.filter((result) => result.success).length;
  return res.status(sent === results.length ? 200 : 207).json({ success: sent === results.length, sent, failed: results.length - sent, results });
});

app.use((error, _req, res, _next) => {
  console.error('[HTTP] request failed', error);
  res.status(500).json({ error: error instanceof Error ? error.message : 'Internal server error' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[HTTP] Baileys service listening on ${PORT}`);
  fs.mkdirSync(AUTH_ROOT, { recursive: true });
  for (const directory of fs.readdirSync(AUTH_ROOT, { withFileTypes: true })) {
    if (directory.isDirectory() && fs.existsSync(path.join(AUTH_ROOT, directory.name, 'creds.json'))) {
      void connectWhatsApp(directory.name);
    }
  }
});
