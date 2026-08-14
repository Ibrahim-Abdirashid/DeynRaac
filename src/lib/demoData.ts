export const DEMO_COMPANY = {
  id: 'company-somhealth',
  name: 'SomHealth Pharmaceutical Supplies',
  phone: '+252611234567',
  email: 'accounts@somhealth.com',
  address: 'Bakaara Market, Mogadishu, Somalia',
  currency: 'USD',
  paymentInstructions: 'Please pay to:\nSalaam Bank – Account: 1001234567\nPremier Bank – Account: 2009876543\nEVC Plus: +252611234567\n\nInclude your customer ID in the reference.',
  defaultTemplateId: 'template-default',
};

export let DEMO_CUSTOMERS_LIST: any[] = [];
export let DEMO_INVOICES_LIST: any[] = [];
export let DEMO_PAYMENTS_LIST: any[] = [];
export let DEMO_STATEMENTS_LIST: any[] = [];

export function clearDemoCustomersMemory() {
  DEMO_CUSTOMERS_LIST.length = 0;
  DEMO_INVOICES_LIST.length = 0;
  DEMO_PAYMENTS_LIST.length = 0;
  DEMO_STATEMENTS_LIST.length = 0;
}

export function addDemoCustomerMemory(customer: any) {
  const existingIdx = DEMO_CUSTOMERS_LIST.findIndex(
    (c) => c.id === customer.id || (c.externalId && c.externalId === customer.externalId) || (c.phone && customer.phone && c.phone === customer.phone)
  );
  if (existingIdx >= 0) {
    DEMO_CUSTOMERS_LIST[existingIdx] = {
      ...DEMO_CUSTOMERS_LIST[existingIdx],
      ...customer,
      totalBalance: customer.totalBalance !== undefined ? customer.totalBalance : DEMO_CUSTOMERS_LIST[existingIdx].totalBalance ?? 0,
    };
    return DEMO_CUSTOMERS_LIST[existingIdx];
  } else {
    const newCust = {
      id: customer.id || `cust-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      externalId: customer.externalId || customer.customerId || '',
      name: customer.name || customer.businessName || '',
      contactPerson: customer.contactPerson || customer.contactName || '',
      phone: customer.phone || customer.normalizedPhone || '',
      originalPhone: customer.originalPhone || customer.phone || '',
      email: customer.email || '',
      address: customer.address || '',
      city: customer.city || '',
      paymentTerms: customer.paymentTerms || '',
      creditLimit: customer.creditLimit || 0,
      status: customer.status || 'Active',
      currency: customer.currency || 'USD',
      totalBalance: customer.totalBalance || 0,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    DEMO_CUSTOMERS_LIST.push(newCust);
    return newCust;
  }
}

export function addDemoInvoiceMemory(invoice: any) {
  const existingIdx = DEMO_INVOICES_LIST.findIndex(
    (inv) => inv.customerId === invoice.customerId && inv.invoiceNumber === invoice.invoiceNumber
  );
  const invObj = {
    id: invoice.id || `inv-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    customerId: invoice.customerId,
    invoiceNumber: invoice.invoiceNumber,
    invoiceDate: invoice.invoiceDate || new Date().toISOString(),
    dueDate: invoice.dueDate || null,
    invoiceAmount: Number(invoice.invoiceAmount || 0),
    paidAmount: Number(invoice.paidAmount || 0),
    remainingAmount: Number(invoice.remainingAmount || 0),
    currency: invoice.currency || 'USD',
    status: invoice.status || (Number(invoice.remainingAmount || 0) <= 0 ? 'paid' : 'pending'),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (existingIdx >= 0) {
    DEMO_INVOICES_LIST[existingIdx] = invObj;
  } else {
    DEMO_INVOICES_LIST.push(invObj);
  }
  return invObj;
}

export function getDemoInvoicesForCustomer(customerId: string) {
  return DEMO_INVOICES_LIST.filter((inv) => inv.customerId === customerId);
}

export function recalculateDemoCustomerBalance(customerId: string): number {
  const custInvoices = getDemoInvoicesForCustomer(customerId);
  const totalBalance = custInvoices.reduce((sum, inv) => sum + Number(inv.remainingAmount || 0), 0);
  
  const cust = DEMO_CUSTOMERS_LIST.find((c) => c.id === customerId || c.externalId === customerId);
  if (cust) {
    cust.totalBalance = totalBalance;
  }
  return totalBalance;
}

export const DEMO_TEMPLATES_LIST = [
  {
    id: 'template-default',
    companyId: 'company-somhealth',
    name: 'Standard Balance Reminder',
    body: 'Dear {{customer_name}},\n\nYour account statement for {{month}} {{year}} is ready.\n\nOutstanding Balance: {{currency}} {{balance}}\n\nPlease review the attached PDF statement.\n\nThank you for doing business with {{company_name}}.\n\nContact: {{company_phone}}',
    isDefault: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];
