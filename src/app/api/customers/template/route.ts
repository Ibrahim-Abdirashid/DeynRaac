import { NextResponse } from 'next/server';

export async function GET() {
  const csvHeaders = [
    'customer_id',
    'business_name',
    'contact_name',
    'phone',
    'status',
  ];

  const exampleRow1 = [
    'CUST-0001',
    'Ibrahim Abdirashid Ibrahim Pharmacy',
    'Ibrahim Abdirashid Ibrahim',
    '0634924649',
    'Active',
  ];

  const exampleRow2 = [
    'CUST-0002',
    'Yusuf Mire Yusuf Pharmacy',
    'Yusuf Mire Yusuf',
    '0906440494',
    'Active',
  ];

  const csvContent = [
    csvHeaders.join(','),
    exampleRow1.map((v) => `"${v}"`).join(','),
    exampleRow2.map((v) => `"${v}"`).join(','),
  ].join('\n');

  return new NextResponse(csvContent, {
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': 'attachment; filename="customer_master_import_template.csv"',
    },
  });
}
