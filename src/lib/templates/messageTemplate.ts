// Message template engine with variable replacement

export interface TemplateVariables {
  customer_name: string;
  month: string;
  year: string;
  balance: string;
  currency: string;
  company_name: string;
  company_phone?: string;
  statement_date?: string;
  due_date?: string;
  customer_id?: string;
}

export const DEFAULT_TEMPLATE = `Dear {{customer_name}},

Your account statement for {{month}} {{year}} is ready.

Your current outstanding balance is {{currency}} {{balance}}.

Please review the attached statement and contact us after making your payment.

Thank you for doing business with {{company_name}}.

Contact: {{company_phone}}`;

export function renderTemplate(template: string, variables: TemplateVariables): string {
  let result = template;

  // Replace all {{variable}} patterns
  for (const [key, value] of Object.entries(variables)) {
    const pattern = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
    result = result.replace(pattern, value ?? '');
  }

  // Remove any unreplaced variables (optional chaining)
  result = result.replace(/\{\{[^}]+\}\}/g, '');

  return result.trim();
}

export function getSupportedVariables(): Array<{ variable: string; description: string }> {
  return [
    { variable: '{{customer_name}}', description: 'Full customer name' },
    { variable: '{{month}}', description: 'Statement month (e.g. August)' },
    { variable: '{{year}}', description: 'Statement year (e.g. 2026)' },
    { variable: '{{balance}}', description: 'Outstanding balance amount' },
    { variable: '{{currency}}', description: 'Currency code (e.g. USD)' },
    { variable: '{{company_name}}', description: 'Your company name' },
    { variable: '{{company_phone}}', description: 'Your company phone number' },
    { variable: '{{statement_date}}', description: 'Date the statement was generated' },
    { variable: '{{due_date}}', description: 'Earliest due date of outstanding invoices' },
  ];
}

export function buildTemplateVariables(
  customerName: string,
  month: number,
  year: number,
  balance: number,
  currency: string,
  companyName: string,
  companyPhone?: string,
  statementDate?: Date
): TemplateVariables {
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  return {
    customer_name: customerName,
    month: monthNames[month - 1] ?? String(month),
    year: String(year),
    balance: balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    currency,
    company_name: companyName,
    company_phone: companyPhone ?? '',
    statement_date: statementDate
      ? statementDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
      : new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
  };
}
