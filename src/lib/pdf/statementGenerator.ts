import PDFDocument from 'pdfkit';
import path from 'path';
import fs from 'fs';
import { format } from 'date-fns';

export interface StatementData {
  companyName: string;
  companyPhone?: string;
  companyEmail?: string;
  companyAddress?: string;
  paymentInstructions?: string;
  customerName: string;
  customerPhone: string;
  customerExternalId?: string;
  statementMonth: number;
  statementYear: number;
  statementDate: Date;
  currency: string;
  totalBalance: number;
  invoices: Array<{
    invoiceNumber: string;
    invoiceDate: Date;
    dueDate?: Date | null;
    invoiceAmount: number;
    paidAmount: number;
    remainingAmount: number;
    status: string;
    description?: string;
  }>;
}

const BRAND = {
  name: 'Shafici Pharmaceutical & Medical supplies wholesaler',
  phone: '+252 61 0000000',
  email: 'accounts@shaficipharmaceutical.com',
};

const COLORS = {
  primary: '#004b9b',
  primaryLight: '#eaf3fc',
  accent: '#41A62A',
  accentLight: '#eef8eb',
  danger: '#c9362b',
  border: '#004b9b',
  text: '#18324a',
  muted: '#60758a',
  white: '#ffffff',
  row: '#f7fafc',
};

const PAGE_MARGIN = 40;
const TABLE_HEADER_HEIGHT = 24;
const TABLE_ROW_HEIGHT = 21;

function findShaficiLogo(): string | null {
  const candidates = [
    path.join(process.cwd(), 'public', 'shafici-logo.png'),
    path.join(process.cwd(), 'public', 'shafici-logo.jpeg'),
    path.join(process.cwd(), 'public', 'shafici-logo.jpg'),
    path.join(process.cwd(), 'public', 'images', 'logo.png'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

export async function generateStatementPdf(
  data: StatementData,
  outputDir: string,
): Promise<string> {
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  const monthName = format(new Date(data.statementYear, data.statementMonth - 1), 'MMMM');
  const safeCustomerName = data.customerName.replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_');
  const fileName = `${safeCustomerName}_${data.statementYear}_${String(data.statementMonth).padStart(2, '0')}_Statement.pdf`;
  const filePath = path.join(outputDir, fileName);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: PAGE_MARGIN, right: PAGE_MARGIN, bottom: PAGE_MARGIN, left: PAGE_MARGIN },
      bufferPages: true,
      autoFirstPage: true,
    });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    const left = PAGE_MARGIN;
    const contentWidth = doc.page.width - PAGE_MARGIN * 2;
    const right = left + contentWidth;
    const footerTop = doc.page.height - PAGE_MARGIN - 27;
    const contentBottom = footerTop - 12;
    const statementDate = format(data.statementDate, 'MMMM dd, yyyy');
    const companyPhone = data.companyPhone || BRAND.phone;
    const companyEmail = data.companyEmail || BRAND.email;
    const companyAddress = data.companyAddress || 'Mogadishu, Somalia';

    const columns = {
      date: { x: left + 7, width: 63 },
      invoice: { x: left + 73, width: 82 },
      description: { x: left + 158, width: 102 },
      invoiced: { x: left + 263, width: 76 },
      paid: { x: left + 342, width: 70 },
      balance: { x: left + 415, width: contentWidth - 422 },
    };

    const drawTableHeader = (y: number) => {
      doc.roundedRect(left, y, contentWidth, TABLE_HEADER_HEIGHT, 3).fill(COLORS.primary);
      doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7.5)
        .text('DATE', columns.date.x, y + 8, { width: columns.date.width })
        .text('INVOICE #', columns.invoice.x, y + 8, { width: columns.invoice.width })
        .text('DESCRIPTION', columns.description.x, y + 8, { width: columns.description.width })
        .text('INVOICED', columns.invoiced.x, y + 8, { width: columns.invoiced.width, align: 'right' })
        .text('PAID', columns.paid.x, y + 8, { width: columns.paid.width, align: 'right' })
        .text('BALANCE', columns.balance.x, y + 8, { width: columns.balance.width, align: 'right' });
      doc.y = y + TABLE_HEADER_HEIGHT;
      return doc.y;
    };

    const drawContinuationHeader = () => {
      doc.rect(left, PAGE_MARGIN, contentWidth, 3).fill(COLORS.accent);
      doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(10)
        .text(BRAND.name, left, PAGE_MARGIN + 10, { width: 340, height: 14, ellipsis: true });
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
        .text(`Account Statement • ${monthName} ${data.statementYear} • Continued`, right - 180, PAGE_MARGIN + 11, {
          width: 180,
          align: 'right',
        });
      return drawTableHeader(PAGE_MARGIN + 34);
    };

    // Header: fixed left and right columns prevent the long company name from
    // ever colliding with the statement title.
    doc.rect(left, PAGE_MARGIN, contentWidth, 4).fill(COLORS.accent);
    const logoPath = findShaficiLogo();
    if (logoPath) {
      doc.image(logoPath, left, PAGE_MARGIN + 12, { fit: [42, 42], align: 'center', valign: 'center' });
    } else {
      // Visible two-tone pharmaceutical badge used when no official raster
      // logo is installed in public/.
      doc.roundedRect(left, PAGE_MARGIN + 13, 42, 42, 8).fill(COLORS.primary);
      doc.roundedRect(left + 4, PAGE_MARGIN + 17, 34, 34, 6).lineWidth(2).strokeColor(COLORS.accent).stroke();
      doc.rect(left + 18, PAGE_MARGIN + 21, 7, 26).fill(COLORS.white);
      doc.rect(left + 9, PAGE_MARGIN + 30, 25, 7).fill(COLORS.white);
      doc.circle(left + 33, PAGE_MARGIN + 47, 4).fill(COLORS.accent);
    }

    const companyX = left + 54;
    const companyWidth = 278;
    doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(13)
      .text(BRAND.name, companyX, PAGE_MARGIN + 15, { width: companyWidth, height: 34, ellipsis: true });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.8)
      .text(`${companyPhone}  •  ${companyEmail}`, companyX, PAGE_MARGIN + 51, { width: companyWidth })
      .text(companyAddress, companyX, PAGE_MARGIN + 63, { width: companyWidth });

    const titleX = right - 155;
    doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(15)
      .text('ACCOUNT', titleX, PAGE_MARGIN + 18, { width: 155, align: 'right' })
      .text('STATEMENT', titleX, PAGE_MARGIN + 37, { width: 155, align: 'right' });
    doc.fillColor(COLORS.accent).font('Helvetica-Bold').fontSize(8)
      .text(`${monthName.toUpperCase()} ${data.statementYear}`, titleX, PAGE_MARGIN + 61, { width: 155, align: 'right' });

    const dividerY = PAGE_MARGIN + 86;
    doc.moveTo(left, dividerY).lineTo(right, dividerY).lineWidth(1).strokeColor(COLORS.border).stroke();

    const customerBoxY = dividerY + 12;
    doc.roundedRect(left, customerBoxY, contentWidth, 68, 6).fillAndStroke(COLORS.primaryLight, COLORS.border);
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7).text('STATEMENT FOR', left + 12, customerBoxY + 10);
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(11)
      .text(data.customerName, left + 12, customerBoxY + 23, { width: 250, height: 15, ellipsis: true });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
      .text(`Phone: ${data.customerPhone}`, left + 12, customerBoxY + 43, { width: 160 })
      .text(`Customer ID: ${data.customerExternalId || '—'}`, left + 174, customerBoxY + 43, { width: 125 });

    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
      .text('STATEMENT DATE', left + 307, customerBoxY + 11, { width: 92 })
      .text('PERIOD', left + 307, customerBoxY + 35, { width: 92 });
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(8)
      .text(statementDate, left + 397, customerBoxY + 11, { width: 105, align: 'right' })
      .text(`${monthName} ${data.statementYear}`, left + 397, customerBoxY + 35, { width: 105, align: 'right' });

    let cursorY = drawTableHeader(customerBoxY + 82);

    data.invoices.forEach((invoice, index) => {
      // Only add a page when this actual row cannot fit. Summary and payment
      // blocks are handled independently after the table.
      if (cursorY + TABLE_ROW_HEIGHT > contentBottom) {
        doc.addPage();
        cursorY = drawContinuationHeader();
      }

      if (index % 2 === 0) doc.rect(left, cursorY, contentWidth, TABLE_ROW_HEIGHT).fill(COLORS.row);
      const overdue = Boolean(invoice.dueDate && new Date(invoice.dueDate) < new Date() && invoice.remainingAmount > 0);
      const textY = cursorY + 6;
      doc.fillColor(COLORS.text).font('Helvetica').fontSize(7.5)
        .text(format(new Date(invoice.invoiceDate), 'dd/MM/yyyy'), columns.date.x, textY, { width: columns.date.width })
        .text(invoice.invoiceNumber, columns.invoice.x, textY, { width: columns.invoice.width, height: 10, ellipsis: true })
        .text(invoice.description || (overdue ? 'Overdue invoice' : 'Account invoice'), columns.description.x, textY, {
          width: columns.description.width,
          height: 10,
          ellipsis: true,
        })
        .text(formatAmount(invoice.invoiceAmount), columns.invoiced.x, textY, { width: columns.invoiced.width, align: 'right' });
      doc.fillColor(COLORS.accent).text(formatAmount(invoice.paidAmount), columns.paid.x, textY, {
        width: columns.paid.width,
        align: 'right',
      });
      doc.fillColor(invoice.remainingAmount > 0 ? COLORS.danger : COLORS.accent).font('Helvetica-Bold')
        .text(formatAmount(invoice.remainingAmount), columns.balance.x, textY, { width: columns.balance.width, align: 'right' });
      doc.moveTo(left, cursorY + TABLE_ROW_HEIGHT).lineTo(right, cursorY + TABLE_ROW_HEIGHT)
        .lineWidth(0.5).strokeColor(COLORS.border).stroke();
      cursorY += TABLE_ROW_HEIGHT;
      doc.y = cursorY;
    });

    const totalInvoiced = data.invoices.reduce((sum, invoice) => sum + invoice.invoiceAmount, 0);
    const totalPaid = data.invoices.reduce((sum, invoice) => sum + invoice.paidAmount, 0);
    const summaryHeight = 64;
    cursorY += 10;
    if (cursorY + summaryHeight > contentBottom) {
      doc.addPage();
      cursorY = PAGE_MARGIN + 12;
    }

    const summaryX = right - 275;
    doc.roundedRect(summaryX, cursorY, 275, summaryHeight, 6).fillAndStroke(COLORS.accentLight, COLORS.accent);
    const summaryLabelX = summaryX + 14;
    const summaryValueX = summaryX + 145;
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7.5)
      .text('TOTAL INVOICED', summaryLabelX, cursorY + 10)
      .text('TOTAL PAID', summaryLabelX, cursorY + 26)
      .text('TOTAL OUTSTANDING', summaryLabelX, cursorY + 44);
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(8.5)
      .text(`${data.currency} ${formatAmount(totalInvoiced)}`, summaryValueX, cursorY + 10, { width: 115, align: 'right' });
    doc.fillColor(COLORS.accent)
      .text(`${data.currency} ${formatAmount(totalPaid)}`, summaryValueX, cursorY + 26, { width: 115, align: 'right' });
    doc.fillColor(COLORS.primary).fontSize(10)
      .text(`${data.currency} ${formatAmount(data.totalBalance)}`, summaryValueX, cursorY + 43, { width: 115, align: 'right' });
    cursorY += summaryHeight;

    if (data.paymentInstructions) {
      const instructionText = data.paymentInstructions.trim();
      const instructionHeight = Math.min(58, doc.heightOfString(instructionText, { width: contentWidth - 24 }) + 29);
      cursorY += 10;
      if (cursorY + instructionHeight > contentBottom) {
        doc.addPage();
        cursorY = PAGE_MARGIN + 12;
      }
      doc.roundedRect(left, cursorY, contentWidth, instructionHeight, 5).fillAndStroke(COLORS.primaryLight, COLORS.border);
      doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(8)
        .text('PAYMENT INSTRUCTIONS', left + 12, cursorY + 9);
      doc.fillColor(COLORS.text).font('Helvetica').fontSize(7.5)
        .text(instructionText, left + 12, cursorY + 23, { width: contentWidth - 24, height: instructionHeight - 27, ellipsis: true });
    }

    // Add footers after pagination is complete. Fixed coordinates keep footer
    // text inside the bottom margin and cannot trigger an accidental page.
    const pageRange = doc.bufferedPageRange();
    for (let pageIndex = pageRange.start; pageIndex < pageRange.start + pageRange.count; pageIndex += 1) {
      doc.switchToPage(pageIndex);
      doc.moveTo(left, footerTop).lineTo(right, footerTop).lineWidth(0.6).strokeColor(COLORS.border).stroke();
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(6.8)
        .text(`${BRAND.name}  •  ${companyPhone}  •  ${companyEmail}`, left, footerTop + 7, {
          width: contentWidth - 45,
          height: 9,
          ellipsis: true,
        })
        .text(`Page ${pageIndex + 1} of ${pageRange.count}`, right - 45, footerTop + 7, { width: 45, align: 'right' });
    }

    doc.end();
    stream.on('finish', () => resolve(filePath));
    stream.on('error', reject);
  });
}

function formatAmount(amount: number): string {
  return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
