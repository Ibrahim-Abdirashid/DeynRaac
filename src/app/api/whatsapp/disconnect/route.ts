import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { callWhatsAppService } from '@/lib/whatsappService';

export async function DELETE() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as { companyId?: string }).companyId;
  if (!companyId) return NextResponse.json({ error: 'No company is associated with this user' }, { status: 400 });

  try {
    const response = await callWhatsAppService(`/api/sessions/${encodeURIComponent(companyId)}`, { method: 'DELETE' });
    const result = await response.json();
    return NextResponse.json(result, { status: response.status });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'WhatsApp service unavailable' }, { status: 502 });
  }
}
