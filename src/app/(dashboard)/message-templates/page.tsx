'use client';

import { useEffect, useState } from 'react';
import { MessageSquare, Plus, Edit2, Check, AlertCircle, Loader2 } from 'lucide-react';

export default function MessageTemplatesPage() {
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ name: '', body: '', isDefault: false });
  const [saving, setSaving] = useState(false);

  const fetchTemplates = () => {
    setLoading(true);
    fetch('/api/templates')
      .then(r => r.json())
      .then(d => setTemplates(d.templates ?? []))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchTemplates(); }, []);

  const handleEdit = (t: any) => {
    setEditingId(t.id);
    setFormData({ name: t.name, body: t.body, isDefault: t.isDefault });
  };

  const handleNew = () => {
    setEditingId('new');
    setFormData({ name: '', body: '', isDefault: templates.length === 0 });
  };

  const handleCancel = () => {
    setEditingId(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    
    const method = editingId === 'new' ? 'POST' : 'PUT';
    const payload = editingId === 'new' ? formData : { ...formData, id: editingId };

    try {
      const res = await fetch('/api/templates', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setEditingId(null);
        fetchTemplates();
      }
    } finally {
      setSaving(false);
    }
  };

  const availableVariables = [
    { tag: '{{customer_name}}', desc: 'Full name of customer' },
    { tag: '{{customer_id}}', desc: 'Odoo ID or system ID' },
    { tag: '{{balance}}', desc: 'Total outstanding amount' },
    { tag: '{{currency}}', desc: 'e.g., USD' },
    { tag: '{{month}}', desc: 'Current month (e.g. August)' },
    { tag: '{{year}}', desc: 'Current year (e.g. 2026)' },
    { tag: '{{company_name}}', desc: 'Your company name' },
    { tag: '{{company_phone}}', desc: 'Your support number' },
  ];

  return (
    <div className="p-8 max-w-5xl">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="page-title">Message Templates</h1>
          <p className="page-subtitle">Configure the WhatsApp messages sent to your customers</p>
        </div>
        {!editingId && (
          <button onClick={handleNew} className="btn-primary">
            <Plus className="w-4 h-4" /> New Template
          </button>
        )}
      </div>

      {editingId && (
        <div className="card mb-8">
          <div className="card-header bg-slate-50 border-b border-slate-200">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-blue-600" />
              {editingId === 'new' ? 'Create Template' : 'Edit Template'}
            </h2>
          </div>
          <div className="card-body">
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="label">Template Name</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  className="input"
                  placeholder="e.g. Standard Monthly Reminder"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="label mb-0">Message Body</label>
                  <span className="text-xs text-slate-400">PDF Statement will be automatically attached</span>
                </div>
                <textarea
                  value={formData.body}
                  onChange={e => setFormData({ ...formData, body: e.target.value })}
                  className="input min-h-[200px] font-mono text-xs"
                  placeholder="Dear {{customer_name}}, your balance is {{currency}} {{balance}}..."
                  required
                />
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Available Variables</h3>
                <div className="flex flex-wrap gap-2">
                  {availableVariables.map(v => (
                    <div key={v.tag} className="flex items-center gap-1.5 bg-slate-100 px-2 py-1 rounded text-xs">
                      <code className="text-blue-700 font-bold">{v.tag}</code>
                      <span className="text-slate-500">— {v.desc}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.isDefault}
                    onChange={e => setFormData({ ...formData, isDefault: e.target.checked })}
                    className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-600"
                  />
                  <span className="text-sm font-medium text-slate-700">Set as default template</span>
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button type="button" onClick={handleCancel} className="btn-ghost">Cancel</button>
                <button type="submit" disabled={saving} className="btn-primary">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  Save Template
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="w-8 h-8 animate-spin text-slate-300" /></div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {templates.map(t => (
            <div key={t.id} className={`card ${t.isDefault ? 'border-blue-200 ring-1 ring-blue-100' : ''}`}>
              <div className="card-header py-3 flex items-center justify-between bg-slate-50">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-slate-900">{t.name}</h3>
                  {t.isDefault && <span className="badge badge-pending">Default</span>}
                </div>
                <button onClick={() => handleEdit(t)} className="btn-ghost px-2 py-1 text-xs">
                  <Edit2 className="w-3.5 h-3.5" /> Edit
                </button>
              </div>
              <div className="card-body bg-[url('https://raw.githubusercontent.com/FortAwesome/Font-Awesome/6.x/svgs/brands/whatsapp.svg')] bg-opacity-5">
                <div className="bg-[#e1f5c4] rounded-2xl rounded-tr-none p-3 shadow-sm text-sm text-slate-800 whitespace-pre-wrap border border-green-200/50">
                  {t.body}
                </div>
              </div>
            </div>
          ))}
          {templates.length === 0 && !editingId && (
            <div className="col-span-full empty-state py-12">
              <AlertCircle className="w-8 h-8 text-amber-500 mb-3" />
              <p className="text-slate-600 font-medium">No templates configured</p>
              <button onClick={handleNew} className="btn-secondary mt-3 text-sm">Create your first template</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
