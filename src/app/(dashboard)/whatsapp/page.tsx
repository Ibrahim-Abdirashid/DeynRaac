'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, QrCode, RefreshCw, Smartphone, WifiOff } from 'lucide-react';

interface WhatsAppStatus {
  status: 'disconnected' | 'disconnecting' | 'connecting' | 'qr' | 'connected' | 'unavailable';
  connected: boolean;
  identifier?: string | null;
  error?: string;
}

interface QrResponse {
  qr?: string | null;
  matrix?: boolean[][] | null;
}

export default function WhatsAppPage() {
  const [identifier, setIdentifier] = useState('');
  const [status, setStatus] = useState<WhatsAppStatus>({ status: 'disconnected', connected: false });
  const [matrix, setMatrix] = useState<boolean[][] | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState('');

  const refreshStatus = useCallback(async () => {
    try {
      const response = await fetch('/api/whatsapp/status', { cache: 'no-store' });
      const body = await response.json() as WhatsAppStatus;
      setStatus(body);
      if (body.identifier) setIdentifier((current) => current || body.identifier || '');

      if (body.status === 'qr' || body.status === 'connecting') {
        const qrResponse = await fetch('/api/whatsapp/qr', { cache: 'no-store' });
        const qrBody = await qrResponse.json() as QrResponse;
        setMatrix(qrBody.matrix ?? null);
      } else if (body.connected) {
        setMatrix(null);
        setConnecting(false);
      } else {
        setMatrix(null);
        setConnecting(false);
      }
    } catch (caught: unknown) {
      setStatus({ status: 'unavailable', connected: false });
      setError(caught instanceof Error ? caught.message : 'Unable to reach the WhatsApp service');
    }
  }, []);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => void refreshStatus(), 0);
    const pollTimer = window.setInterval(() => void refreshStatus(), 2000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(pollTimer);
    };
  }, [refreshStatus]);

  const connect = async () => {
    if (!identifier.trim()) {
      setError('Enter a WhatsApp phone number or company identifier.');
      return;
    }

    setConnecting(true);
    setError('');
    setMatrix(null);
    try {
      const response = await fetch('/api/whatsapp/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      const body = await response.json() as WhatsAppStatus;
      if (!response.ok) throw new Error(body.error ?? 'Unable to initialize WhatsApp');
      setStatus(body);
      await refreshStatus();
    } catch (caught: unknown) {
      setConnecting(false);
      setError(caught instanceof Error ? caught.message : 'Unable to initialize WhatsApp');
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Disconnect WhatsApp and delete this company’s saved session? You will need to scan a new QR code to reconnect.')) return;

    setDisconnecting(true);
    setError('');
    try {
      const response = await fetch('/api/whatsapp/disconnect', { method: 'DELETE' });
      const body = await response.json() as WhatsAppStatus;
      if (!response.ok) throw new Error(body.error ?? 'Unable to disconnect WhatsApp');
      setStatus({ status: 'disconnected', connected: false });
      setIdentifier('');
      setMatrix(null);
      setConnecting(false);
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : 'Unable to disconnect WhatsApp');
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl p-8">
      <div className="mb-8">
        <h1 className="page-title">WhatsApp Connection</h1>
        <p className="page-subtitle">Pair a company-specific WhatsApp session for statement delivery</p>
      </div>

      <div className="card p-6">
        <div className="mb-6 flex items-center gap-3">
          <div className={`flex h-12 w-12 items-center justify-center rounded-full ${status.connected ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-600'}`}>
            {status.connected ? <CheckCircle2 className="h-6 w-6" /> : <Smartphone className="h-6 w-6" />}
          </div>
          <div>
            <div className="font-semibold text-slate-900">{status.connected ? 'Connected' : status.status === 'qr' ? 'Scan QR Code' : 'Not Connected'}</div>
            <div className="text-sm text-slate-500">
              {status.connected ? 'This company session is ready to send WhatsApp messages.' : 'Connect and scan the QR code with WhatsApp on your phone.'}
            </div>
          </div>
        </div>

        {error && <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}

        <label className="mb-2 block text-sm font-medium text-slate-700" htmlFor="whatsapp-identifier">
          Phone number or company identifier
        </label>
        <div className="flex gap-3">
          <input
            id="whatsapp-identifier"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            disabled={connecting || status.connected}
            placeholder="e.g. +252 61 234 5678 or Main Office"
            className="input flex-1"
          />
          <button onClick={() => void connect()} disabled={connecting || status.connected} className="btn-primary min-w-32 justify-center">
            {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
            {status.connected ? 'Connected' : connecting ? 'Connecting' : 'Connect'}
          </button>
        </div>

        {status.connected && (
          <div className="mt-6 border-t border-slate-100 pt-6">
            <button
              onClick={() => void disconnect()}
              disabled={disconnecting}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
            >
              {disconnecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
              {disconnecting ? 'Disconnecting…' : 'Disconnect WhatsApp'}
            </button>
            <p className="mt-2 text-center text-xs text-slate-500">This unlinks the device and deletes the saved company session.</p>
          </div>
        )}

        {matrix && !status.connected && (
          <div className="mt-8 border-t border-slate-100 pt-6 text-center">
            <p className="mb-4 text-sm font-medium text-slate-700">WhatsApp → Linked devices → Link a device</p>
            <div className="inline-block rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="WhatsApp pairing QR code">
              <div
                className="grid"
                style={{ gridTemplateColumns: `repeat(${matrix.length}, 4px)` }}
              >
                {matrix.flatMap((row, rowIndex) => row.map((dark, columnIndex) => (
                  <span key={`${rowIndex}-${columnIndex}`} className={`h-1 w-1 ${dark ? 'bg-black' : 'bg-white'}`} />
                )))}
              </div>
            </div>
            <p className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-500">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Waiting for scan confirmation…
            </p>
          </div>
        )}

        {status.status === 'unavailable' && (
          <div className="mt-6 flex items-center gap-2 text-sm text-red-700"><WifiOff className="h-4 w-4" /> WhatsApp service unavailable</div>
        )}
      </div>
    </div>
  );
}
