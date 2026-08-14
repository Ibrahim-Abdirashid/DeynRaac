import fs from 'fs';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';

export async function preprocessOpenXmlBuffer(rawBuffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(rawBuffer);

  for (const filename of Object.keys(zip.files)) {
    if (filename.endsWith('.xml') || filename.endsWith('.rels')) {
      let content = await zip.file(filename)!.async('string');

      // Strip UTF-8 BOM
      if (content.charCodeAt(0) === 0xFEFF) {
        content = content.slice(1);
      }
      content = content.replace(/^\uFEFF/, '');

      // Replace xmlns:x= with default xmlns= namespace
      content = content.replace(/xmlns:x=/g, 'xmlns=');

      // Replace x: prefix from element tags (e.g. <x:workbook>, </x:sheet>, <x:c r="A1">)
      content = content.replace(/<(\/)?x:([a-zA-Z0-9_-]+)/g, (_match, slash, tag) => {
        return `<${slash || ''}${tag}`;
      });

      // Fix relationship Targets starting with /xl/
      if (filename.endsWith('.rels')) {
        if (filename.includes('worksheets')) {
          content = content.replace(/Target="\/xl\//g, 'Target="../');
        } else {
          content = content.replace(/Target="\/xl\//g, 'Target="');
        }
      }

      if (filename === 'xl/workbook.xml') {
        console.log('--- CLEANED xl/workbook.xml ---');
        console.log(content);
      }

      zip.file(filename, content);
    }
  }

  return await zip.generateAsync({ type: 'nodebuffer' });
}

async function testExactUserFile() {
  const filePath = 'C:\\Users\\hp\\Downloads\\DeynRaac_Customers_Essential_10.xlsx';
  console.log('Reading file:', filePath);
  const rawBuffer = fs.readFileSync(filePath);
  console.log('Raw buffer length:', rawBuffer.length, 'bytes');

  const cleanedBuffer = await preprocessOpenXmlBuffer(rawBuffer);
  console.log('Cleaned buffer length:', cleanedBuffer.length, 'bytes');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(cleanedBuffer as any);

  console.log('====================================================');
  console.log('🎉 SUCCESS! EXCELJS SUCCESSFULLY READ WORKBOOK!');
  console.log('Worksheets count:', wb.worksheets.length);
  const sheet = wb.getWorksheet('Customers') || wb.worksheets[0];
  console.log('Sheet name:', sheet.name);
  console.log('Row count:', sheet.rowCount);

  sheet.eachRow((row, rowNum) => {
    const vals: any[] = [];
    row.eachCell({ includeEmpty: true }, (cell) => {
      vals.push(cell.value);
    });
    console.log(`Row ${rowNum}:`, vals);
  });
  console.log('====================================================');
}

testExactUserFile().catch(console.error);
