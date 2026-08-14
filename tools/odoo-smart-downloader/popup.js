const status = document.getElementById('status');

async function state() {
  return chrome.runtime.sendMessage({ type: 'DEYNRAAC_STATE' });
}

async function inspect() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'DEYNRAAC_INSPECT' });
    const current = await state();
    const count = current.capture?.records?.length || 0;
    const review = (current.entries || []).filter((entry) => !entry.verified).length;
    status.innerHTML = `<strong>${count}</strong> customer(s) captured<br><span class="${review ? 'warn' : 'ok'}">${current.entries.length} PDF(s), ${review} need review</span>`;
  } catch {
    status.innerHTML = '<span class="warn">Open an Odoo page, then try again.</span>';
  }
}

document.getElementById('capture').onclick = inspect;
document.getElementById('manifest').onclick = async () => {
  const current = await state();
  const payload = JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), entries: current.entries || [] }, null, 2);
  await chrome.downloads.download({ url: `data:application/json;charset=utf-8,${encodeURIComponent(payload)}`, filename: 'deynraac-manifest.json', saveAs: true });
};
document.getElementById('clear').onclick = async () => { await chrome.runtime.sendMessage({ type: 'DEYNRAAC_CLEAR' }); await inspect(); };
inspect();
