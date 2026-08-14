import { AlertTriangle } from 'lucide-react';

export default function DemoBanner() {
  const isDemoMode = process.env.DEMO_MODE === 'true';
  if (!isDemoMode) return null;

  return (
    <div className="demo-banner">
      <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
      <span className="font-semibold text-amber-700">DEMO MODE ACTIVE</span>
      <span className="text-amber-600">— You are viewing simulated data. No real messages will be sent.</span>
    </div>
  );
}
