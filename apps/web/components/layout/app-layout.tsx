'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sidebar } from './sidebar';
import { TopHeader } from './top-header';
import { useAuth } from '../../lib/auth-context';
import { Loader2 } from 'lucide-react';

interface AppLayoutProps {
  children: React.ReactNode;
  breadcrumbs?: string[];
  onQuickLog?: () => void;
}

export function AppLayout({
  children,
  breadcrumbs,
  onQuickLog,
}: AppLayoutProps) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [isLoading, user, router]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-on-surface-variant text-sm">
          <div className="w-11 h-11 rounded-2xl bg-surface-container-low border border-outline-variant flex items-center justify-center shadow-sm">
            <Loader2 className="w-5 h-5 animate-spin text-primary" />
          </div>
          <span>Caricamento del tuo spazio...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <div className="min-h-screen bg-background text-on-surface font-sans selection:bg-primary/20 selection:text-on-surface overflow-x-hidden">
      {/* Responsive Navigation Sidebar & Mobile Drawer */}
      <Sidebar
        isOpen={isMobileNavOpen}
        onClose={() => setIsMobileNavOpen(false)}
      />

      {/* Main Content Area */}
      <div className="lg:pl-72 min-w-0">
        <TopHeader
          breadcrumbs={breadcrumbs}
          onQuickLog={onQuickLog}
          onMenuClick={() => setIsMobileNavOpen(true)}
        />
        <main className="w-full pt-20 pb-10 px-4 sm:px-6 lg:px-8 min-h-screen bg-background">
          {children}
        </main>
      </div>
    </div>
  );
}
