'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Dumbbell,
  UtensilsCrossed,
  TrendingUp,
  Sparkles,
  LogOut,
  X,
  Smartphone,
  QrCode,
  Watch,
  ShieldCheck,
  Server,
} from 'lucide-react';
import { useAuth } from '../../lib/auth-context';
import { ThemeToggle } from './theme-toggle';
import { ExperienceModeToggle } from './experience-mode-toggle';
import { MobilePairingModal } from '../pairing/MobilePairingModal';

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}

const NAV_ITEMS = [
  {
    label: 'Panoramica',
    href: '/dashboard',
    icon: LayoutDashboard,
    badge: null,
  },
  {
    label: 'Allenamenti',
    href: '/workouts',
    icon: Dumbbell,
    badge: null,
  },
  {
    label: 'Nutrizione',
    href: '/nutrition',
    icon: UtensilsCrossed,
    badge: null,
  },
  {
    label: 'Progressi',
    href: '/progress',
    icon: TrendingUp,
    badge: null,
  },
  {
    label: 'Wearables',
    href: '/wearables',
    icon: Watch,
    badge: null,
  },
  {
    label: 'Coach AI',
    href: '/insights',
    icon: Sparkles,
    badge: 'AI',
  },
  {
    label: 'Sicurezza & MCP',
    href: '/security',
    icon: ShieldCheck,
    badge: null,
  },
];

export function Sidebar({ isOpen = false, onClose }: SidebarProps) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [isPairingModalOpen, setIsPairingModalOpen] = useState(false);

  const visibleNavItems =
    user?.role === 'ADMIN'
      ? [
          ...NAV_ITEMS,
          {
            label: 'Sistema',
            href: '/admin',
            icon: Server,
            badge: 'ADMIN',
          },
        ]
      : NAV_ITEMS;

  useEffect(() => {
    if (!isOpen || !onClose) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Navigazione principale"
        className={`fixed left-0 top-0 bottom-0 w-72 bg-surface-container-low border-r border-outline-variant z-50 flex flex-col justify-between p-4 transition-transform duration-200 ease-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col gap-5 min-h-0 overflow-y-auto">
          {/* Brand Header */}
          <div className="flex items-center justify-between gap-2 px-2 pt-1">
            <Link
              href="/dashboard"
              onClick={onClose}
              className="flex items-center gap-3 min-w-0 group"
            >
              <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-lg shrink-0 transition-transform group-hover:scale-105">
                <span aria-hidden="true">🌸</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-display text-lg font-semibold tracking-tight text-on-surface truncate">
                  HaruKaizen
                </span>
                <span className="text-[11px] text-on-surface-variant truncate">
                  改善 • Equilibrio Quotidiano
                </span>
              </div>
            </Link>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Chiudi menu"
                className="lg:hidden p-2 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="h-px bg-outline-variant/70 mx-2" />

          {/* Section Label */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-outline px-3 mb-1">
              Il tuo percorso
            </span>

            {/* Navigation List */}
            <nav className="flex flex-col gap-1">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  pathname === item.href ||
                  (item.href !== '/dashboard' && pathname.startsWith(item.href));

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm transition-all ${
                      isActive
                        ? 'bg-primary text-on-primary font-semibold shadow-sm'
                        : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface font-medium'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 ${
                          isActive ? 'text-on-primary' : 'text-on-surface-variant'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.badge && (
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                          isActive
                            ? 'bg-on-primary/20 text-on-primary'
                            : 'bg-secondary-container text-on-secondary-container'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>

        {/* Footer Controls: Experience Mode, Theme Toggle, Mobile Pairing & User Card */}
        <div className="flex flex-col gap-2.5 pt-4 border-t border-outline-variant/70">
          <ExperienceModeToggle variant="sidebar" />
          <ThemeToggle variant="sidebar" />
          <button
            type="button"
            onClick={() => {
              onClose?.();
              setIsPairingModalOpen(true);
            }}
            aria-label="Collega Smartphone tramite QR Code"
            title="Collega l'app mobile HaruKaizen tramite QR Code"
            className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/80 text-on-surface transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-sm font-medium min-w-0">
              <Smartphone className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">Collega Smartphone</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface-variant shrink-0">
              <QrCode className="w-3 h-3 text-primary" />
              <span>QR</span>
            </span>
          </button>

          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface-container border border-outline-variant/70">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-primary/15 border border-primary/25 flex items-center justify-center font-label-data-sm text-xs font-bold text-primary shrink-0">
                {user?.email ? user.email.slice(0, 2).toUpperCase() : 'HK'}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-sm font-semibold text-on-surface truncate">
                  {user?.email?.split('@')[0] || 'Profilo'}
                </span>
                <span className="text-[11px] text-on-surface-variant truncate">
                  {user?.role === 'ADMIN' ? 'Amministratore' : 'Account Personale'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => logout()}
              title="Esci dall'account"
              aria-label="Esci dall'account"
              className="p-2 rounded-lg text-on-surface-variant hover:text-error hover:bg-error-container/60 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      <MobilePairingModal
        isOpen={isPairingModalOpen}
        onClose={() => setIsPairingModalOpen(false)}
      />
    </>
  );
}
