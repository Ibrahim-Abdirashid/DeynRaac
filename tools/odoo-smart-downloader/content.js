const ID_PATTERN = /\bCUST[-\s]?\d+\b/i;
const ACTION_PATTERN = /download|export|print|pdf|ledger|statement|soo dej/i;

function clean(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function recordFromElement(element) {
  const row = element?.closest?.('tr, .o_data_row, .o_kanban_record, .o_form_view, [data-res-id], [data-id]');
  const root = row || document.querySelector('.o_form_view') || document.body;
  const text = clean(root?.innerText);
  const externalId = text.match(ID_PATTERN)?.[0]?.replace(/\s/g, '').toUpperCase() || '';
  const recordId = root?.dataset?.resId || root?.dataset?.id || root?.getAttribute?.('data-id') || '';
  const nameNode = root?.querySelector?.(
    '[name="name"] input, [name="partner_id"] .o_field_widget, .o_form_label + .o_field_widget, .o_kanban_record_title, td:not(.o_list_record_selector)'
  );
  let customerName = clean(nameNode?.value || nameNode?.innerText || '');
  if (!customerName && row) {
    customerName = clean([...row.querySelectorAll('td')]
      .map((cell) => clean(cell.innerText))
      .find((value) => value && !/^\d+$/.test(value) && !/^[\d,.$-]+$/.test(value)) || '');
  }
  return { recordId: String(recordId), customerId: externalId, customerName };
}

function selectedRecords() {
  const selectors = [
    'tr:has(input[type="checkbox"]:checked)',
    '.o_data_row.o_selected_row',
    '.o_kanban_record.o_kanban_record_selected',
    '[aria-selected="true"]'
  ];
  const nodes = [...new Set(selectors.flatMap((selector) => {
    try { return [...document.querySelectorAll(selector)]; } catch { return []; }
  }))];
  return nodes.map(recordFromElement).filter((item) => item.customerName || item.customerId || item.recordId);
}

function pageRecord() {
  const title = document.querySelector(
    '.o_form_view .o_field_widget[name="name"], .o_form_view h1, .breadcrumb-item.active, .o_control_panel .breadcrumb-item:last-child'
  );
  const result = recordFromElement(title);
  if (!result.customerName) result.customerName = clean(title?.textContent || '');
  return result;
}

function capture() {
  const selected = selectedRecords();
  const records = selected.length ? selected : [pageRecord()].filter((item) => item.customerName || item.customerId);
  chrome.runtime.sendMessage({ type: 'DEYNRAAC_CAPTURE', records, pageUrl: location.href });
  return records;
}

document.addEventListener('click', (event) => {
  const target = event.target?.closest?.('button, a, [role="menuitem"], [role="button"]');
  if (target && ACTION_PATTERN.test(clean(target.innerText || target.title || target.getAttribute('aria-label')))) capture();
}, true);

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message?.type === 'DEYNRAAC_INSPECT') respond({ records: capture(), pageUrl: location.href });
});
