'use client';

import { useEffect, useState } from 'react';
import { Save, Building, Phone, Mail, MapPin, DollarSign, FileText, Loader2, CheckCircle2 } from 'lucide-react';

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState('');
  const [company, setCompany] = useState({
    name: '', phone: '', email: '', address: '', currency: 'USD', paymentInstructions: ''
  });

  useEffect(() => {
    fetch('/api/settings')
      .then(r => r.json())
      .then(d => {
        if (d.company) setCompany(d.company);
        setLoading(false);
      });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSuccess('');
    
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(company),
      });
      if (res.ok) {
        setSuccess('Settings saved successfully');
        setTimeout(() => setSuccess(''), 3000);
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="p-8 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>;
  }

  return (
    <div className="p-8 max-w-3xl">
      <div className="mb-8">
        <h1 className="page-title">Company Settings</h1>
        <p className="page-subtitle">Manage your company profile and default configurations</p>
      </div>

      {success && (
        <div className="mb-6 px-4 py-3 bg-green-50 border border-green-200 rounded-xl flex items-center gap-3 text-green-800 text-sm">
          <CheckCircle2 className="w-5 h-5 text-green-600" />
          {success}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <div className="card">
          <div className="card-header"><h2 className="font-semibold text-slate-900">Company Profile</h2></div>
          <div className="card-body space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="label">Company Name</label>
                <div className="relative">
                  <Building className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={company.name || ''}
                    onChange={e => setCompany({ ...company, name: e.target.value })}
                    className="input pl-10"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="label">Base Currency</label>
                <div className="relative">
                  <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={company.currency || ''}
                    onChange={e => setCompany({ ...company, currency: e.target.value })}
                    className="input pl-10"
                    placeholder="e.g. USD"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="label">Phone Number (Support)</label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={company.phone || ''}
                    onChange={e => setCompany({ ...company, phone: e.target.value })}
                    className="input pl-10"
                  />
                </div>
              </div>
              <div>
                <label className="label">Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="email"
                    value={company.email || ''}
                    onChange={e => setCompany({ ...company, email: e.target.value })}
                    className="input pl-10"
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <label className="label">Physical Address</label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
                  <textarea
                    value={company.address || ''}
                    onChange={e => setCompany({ ...company, address: e.target.value })}
                    className="input pl-10 min-h-[80px]"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header"><h2 className="font-semibold text-slate-900">Payment Instructions</h2></div>
          <div className="card-body">
            <p className="text-sm text-slate-500 mb-4">
              These instructions will be displayed on the generated PDF statements.
            </p>
            <div className="relative">
              <FileText className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
              <textarea
                value={company.paymentInstructions || ''}
                onChange={e => setCompany({ ...company, paymentInstructions: e.target.value })}
                className="input pl-10 min-h-[120px]"
                placeholder="e.g. Please pay to Salaam Bank Account: 123456789"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary py-2.5 px-6">
            {saving ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</>
            ) : (
              <><Save className="w-4 h-4" /> Save Changes</>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
