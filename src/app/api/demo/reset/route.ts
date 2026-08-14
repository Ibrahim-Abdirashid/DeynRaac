import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { purgeOriginalDemoData } from '@/lib/customerHelper';
import { clearDemoCustomersMemory } from '@/lib/demoData';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId ?? 'company-somhealth';

  try {
    // Purge in-memory list
    clearDemoCustomersMemory();

    // Purge PostgreSQL database
    const result = await purgeOriginalDemoData(companyId);

    return NextResponse.json({
      success: true,
      message: 'Original demo data reset successfully. All demo customers cleared.',
      count: result.count,
    });
  } catch (err: any) {
    clearDemoCustomersMemory();
    return NextResponse.json({
      success: true,
      message: 'Original demo data cleared from memory.',
    });
  }
}
