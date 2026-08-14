import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { normalizePhone } from '@/lib/accountingImporter';
import { analyzeFlexibleTable, type HeaderAliases } from '@/lib/flexibleImport';

const CUSTOMER_ALIASES: HeaderAliases = {
  business_name: ['customer name', 'full name', 'business name', 'customer', 'name', 'company', 'pharmacy', 'clinic'],
  phone: ['phone number', 'mobile', 'mobile number', 'whatsapp', 'telephone', 'tel', 'contact number'],
  balance: ['balance', 'outstanding balance', 'amount due', 'remaining amount', 'receivable', 'debt'],
  customer_id: ['customer id', 'customer code', 'external id', 'account code', 'id', 'code'],
  contact_name: ['contact name', 'contact person', 'representative'],
  email: ['email', 'email address'],
  address: ['address', 'street'],
  city: ['city', 'town', 'location'],
  payment_terms: ['payment terms', 'terms'],
  credit_limit: ['credit limit', 'credit'],
  status: ['status', 'state', 'active'],
};

function parseAmount(value: string): number {
  const normalized = value.replace(/[^0-9.-]/g, '');
  return Number.parseFloat(normalized) || 0;
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) return NextResponse.json({ success: false, error: 'No spreadsheet was received.' }, { status: 400 });
    const table = await analyzeFlexibleTable(Buffer.from(await file.arrayBuffer()), file.name, CUSTOMER_ALIASES);

    if (table.headers.length === 0) {
      return NextResponse.json({ success: false, error: 'The spreadsheet does not contain readable rows.' }, { status: 400 });
    }

    const missingRequiredFields = ['business_name', 'phone'].filter((field) => !table.mapping[field]);
    const seenIds = new Set<string>();
    const seenPhones = new Set<string>();
    const errors: Array<{ row: number; field: string; message: string }> = [];
    let duplicateCount = 0;
    let invalidPhoneCount = 0;
    let autoIdCounter = 1;

    const customers = table.rows.map((raw, index) => {
      const rowNumber = table.headerRow + index + 1;
      const name = String(raw.business_name || '').trim();
      const rawPhone = String(raw.phone || '').trim();
      let customerId = String(raw.customer_id || '').trim();
      const phone = normalizePhone(rawPhone);
      const rowErrors: string[] = [];
      if (!name) rowErrors.push('Customer name is required');
      if (!rawPhone) rowErrors.push('Phone number is required');
      if (rawPhone && !phone.isValid) {
        rowErrors.push('Invalid phone format');
        invalidPhoneCount += 1;
      }
      if (!customerId) customerId = `CUST-${String(autoIdCounter++).padStart(4, '0')}`;
      const isDuplicate = seenIds.has(customerId) || Boolean(phone.normalizedPhone && seenPhones.has(phone.normalizedPhone));
      if (isDuplicate) {
        duplicateCount += 1;
        rowErrors.push('Duplicate customer ID or phone number');
      }
      seenIds.add(customerId);
      if (phone.normalizedPhone) seenPhones.add(phone.normalizedPhone);
      rowErrors.forEach((message) => errors.push({ row: rowNumber, field: 'validation', message }));
      return {
        rowNumber,
        customerId,
        businessName: name,
        contactPerson: raw.contact_name || '',
        phoneInput: rawPhone,
        normalizedPhone: phone.normalizedPhone,
        originalPhone: phone.originalPhone || rawPhone,
        email: raw.email || '',
        address: raw.address || '',
        city: raw.city || '',
        paymentTerms: raw.payment_terms || '',
        creditLimit: parseAmount(raw.credit_limit || ''),
        totalBalance: parseAmount(raw.balance || ''),
        status: String(raw.status || 'Active').toLowerCase() === 'inactive' ? 'Inactive' : 'Active',
        isValid: rowErrors.length === 0,
        isDuplicate,
        errors: rowErrors,
      };
    });
    const validCount = customers.filter((customer) => customer.isValid).length;

    return NextResponse.json({
      success: true,
      mapping: {
        availableColumns: table.headers,
        selected: table.mapping,
        requiredFields: ['business_name', 'phone'],
        missingRequiredFields,
        headerRow: table.headerRow,
        skippedRows: table.skippedRows,
      },
      summary: {
        totalRows: customers.length,
        validRows: validCount,
        invalidRows: customers.length - validCount,
        duplicateCustomers: duplicateCount,
        invalidPhones: invalidPhoneCount,
        customersDetected: customers.length,
        validCustomers: validCount,
        invalidCustomers: customers.length - validCount,
      },
      customers,
      errors,
    });
  } catch (error: unknown) {
    console.error('Customer master analyze error:', error);
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Failed to analyze customer file' }, { status: 400 });
  }
}
