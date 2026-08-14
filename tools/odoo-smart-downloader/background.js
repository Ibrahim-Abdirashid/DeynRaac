const GENERIC_REPORT = /^partner ledger report/i;

function safeName(value) {
  return String(value || '').normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 90);
}

async function getState() {
  return chrome.storage.local.get({ capture: null, entries: [] });
}

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message?.type === 'DEYNRAAC_CAPTURE') {
    chrome.storage.local.set({ capture: { records: message.records || [], pageUrl: message.pageUrl, capturedAt: Date.now() } });
  }
  if (message?.type === 'DEYNRAAC_CLEAR') chrome.storage.local.set({ capture: null, entries: [] });
  if (message?.type === 'DEYNRAAC_STATE') getState().then(respond);
  return message?.type === 'DEYNRAAC_STATE';
});

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  (async () => {
    const state = await getState();
    const capture = state.capture;
    const original = item.filename.split(/[\\/]/).pop() || 'Partner Ledger Report.pdf';
    if (!capture || Date.now() - capture.capturedAt > 120000 || !/\.pdf$/i.test(original)) return suggest();

    const records = capture.records || [];
    const url = decodeURIComponent(item.finalUrl || item.url || '');
    let owner = records.length === 1 ? records[0] : records.find((record) => record.recordId && new RegExp(`(?:id|ids|active_id|active_ids)[^0-9]+${record.recordId}(?:\\D|$)`).test(url));
    const verified = Boolean(owner && (records.length === 1 || owner.recordId));
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const prefix = owner ? safeName(owner.customerId || owner.customerName) : 'NEEDS_REVIEW';
    const renamed = GENERIC_REPORT.test(original) || owner ? `${prefix || 'NEEDS_REVIEW'}__${stamp}.pdf` : original;
    const entry = {
      fileName: renamed,
      originalFileName: original,
      customerId: owner?.customerId || '',
      customerName: owner?.customerName || '',
      odooRecordId: owner?.recordId || '',
      verified,
      sourceUrl: capture.pageUrl,
      downloadedAt: new Date().toISOString()
    };
    await chrome.storage.local.set({ entries: [...state.entries, entry] });
    suggest({ filename: renamed, conflictAction: 'uniquify' });
  })().catch(() => suggest());
  return true;
});
