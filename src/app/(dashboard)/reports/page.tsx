'use client';

import { BarChart2 } from 'lucide-react';

export default function ReportsPage() {
  return (
    <div className="p-8 h-full flex flex-col items-center justify-center">
      <div className="empty-state py-12">
        <div className="empty-state-icon">
          <BarChart2 className="w-8 h-8 text-blue-500" />
        </div>
        <h1 className="text-xl font-semibold text-slate-900 mt-4 mb-2">Reports & Analytics</h1>
        <p className="text-slate-500 max-w-md mx-auto">
          Comprehensive reporting features are coming in the next version of DeynRaac. 
          You will be able to export statement generation histories and message delivery analytics.
        </p>
      </div>
    </div>
  );
}
