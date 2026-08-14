'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut, useSession } from 'next-auth/react';
import {
  LayoutDashboard, Users, CreditCard, FileText, Send, ListOrdered,
  AlertTriangle, MessageSquare, Upload, BarChart2, Settings, LogOut,
  Pill, FolderUp, Smartphone, Cable,
} from 'lucide-react';

const navItems = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Customers', href: '/customers', icon: Users },
  { label: 'Import Odoo Data', href: '/imports/new', icon: FolderUp },
  { label: 'Outstanding Balances', href: '/outstanding-balances', icon: CreditCard },
  { label: 'Statements', href: '/statements', icon: FileText },
  { label: 'Send Center', href: '/send-center', icon: Send },
  { label: 'Message Queue', href: '/message-queue', icon: ListOrdered },
  { label: 'WhatsApp', href: '/whatsapp', icon: Smartphone },
  { label: 'Integrations', href: '/integrations', icon: Cable },
  { label: 'Failed Messages', href: '/failed-messages', icon: AlertTriangle },
  { label: 'Message Templates', href: '/message-templates', icon: MessageSquare },
  { label: 'Import History', href: '/import-history', icon: Upload },
  { label: 'Reports', href: '/reports', icon: BarChart2 },
  { label: 'Settings', href: '/settings', icon: Settings },
];

export default function Sidebar() {
  const pathname = usePathname();
  const { data: session } = useSession();

  return (
    <aside className="fixed inset-y-0 left-0 w-56 bg-slate-900 flex flex-col z-30">
      {/* Logo */}
      <div className="px-4 py-5 border-b border-slate-700/50">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center flex-shrink-0">
            <Pill className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="text-white font-bold text-base leading-none">DeynRaac</div>
            <div className="text-slate-400 text-[10px] mt-0.5">Debt Management System</div>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-0.5">
        {navItems.map(({ label, href, icon: Icon }) => {
          const isActive = pathname === href || pathname.startsWith(href + '/');
          return (
            <Link
              key={href}
              href={href}
              className={`nav-item ${isActive ? 'active' : ''}`}
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>

      {/* User footer */}
      <div className="px-3 py-3 border-t border-slate-700/50">
        <div className="flex items-center gap-2.5 mb-2.5">
          <div className="w-8 h-8 rounded-full bg-blue-700 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
            {session?.user?.name?.[0] ?? session?.user?.email?.[0] ?? 'U'}
          </div>
          <div className="min-w-0">
            <div className="text-white text-xs font-semibold truncate">{session?.user?.name ?? 'Admin'}</div>
            <div className="text-slate-400 text-[10px] truncate">{session?.user?.email}</div>
          </div>
        </div>
        <button
          onClick={() => signOut({ callbackUrl: '/login' })}
          className="nav-item w-full text-red-400 hover:text-red-300 hover:bg-red-900/20"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
}
