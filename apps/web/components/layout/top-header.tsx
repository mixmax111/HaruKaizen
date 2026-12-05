'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  ChevronDown,
  Plus,
  Bell,
  Dumbbell,
  Utensils,
  Scale,
  Trash2,
  CheckCircle,
  Menu,
} from 'lucide-react';
import { useAuth } from '../../lib/auth-context';
import { ProfileSettingsModal } from '../profile/ProfileSettingsModal';
import { AdvancedFastCaptureModal } from '../nutrition/AdvancedFastCaptureModal';
import { ThemeToggle } from './theme-toggle';
import { ExperienceModeToggle } from './experience-mode-toggle';

interface TopHeaderProps {
  breadcrumbs?: string[];
  onQuickLog?: () => void;
  onOpenProfile?: () => void;
  onMenuClick?: () => void;
}

interface NotificationItem {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  unread: boolean;
}

const BREADCRUMB_LABELS: Record<string, string | null> = {
  Telemetry: null,
  Dashboard: 'Panoramica',
  Workouts: 'Allenamenti',
  'Live Gym Logger': 'Sessione Live',
  Nutrition: 'Nutrizione',
  Progress: 'Progressi',
  Insights: 'Coach AI',
};

export function TopHeader({
  breadcrumbs = ['HaruKaizen', 'Panoramica'],
  onQuickLog,
  onOpenProfile,
  onMenuClick,
}: TopHeaderProps) {
  const { user } = useAuth();
  const router = useRouter();

  const [isQuickLogMenuOpen, setIsQuickLogMenuOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isFastCaptureModalOpen, setIsFastCaptureModalOpen] = useState(false);

  const [notifications, setNotifications] = useState<NotificationItem[]>([
    {
      id: 'notif-1',
      title: 'Diario aggiornato',
      description: 'Tutti i tuoi dati di allenamento e nutrizione sono pronti.',
      timestamp: 'Oggi',
      unread: true,
    },
    {
      id: 'notif-2',
      title: 'Promemoria Kaizen',
      description: 'Piccoli passi quotidiani costruiscono risultati duraturi.',
      timestamp: '1 ora fa',
      unread: false,
    },
  ]);

  const quickLogRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);

  const cleanBreadcrumbs = useMemo(() => {
    const mapped = breadcrumbs
      .map((crumb) =>
        Object.prototype.hasOwnProperty.call(BREADCRUMB_LABELS, crumb)
          ? BREADCRUMB_LABELS[crumb]
          : crumb
      )
      .filter((crumb): crumb is string => Boolean(crumb));
    return mapped.length > 0 ? mapped : ['HaruKaizen', 'Panoramica'];
  }, [breadcrumbs]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        quickLogRef.current &&
        !quickLogRef.current.contains(event.target as Node)
      ) {
        setIsQuickLogMenuOpen(false);
      }
      if (
        notificationsRef.current &&
        !notificationsRef.current.contains(event.target as Node)
      ) {
        setIsNotificationsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleClearNotifications = () => {
    setNotifications([]);
  };

  const handleOpenProfile = () => {
    if (onOpenProfile) {
      onOpenProfile();
    } else {
      setIsProfileModalOpen(true);
    }
  };

  const handleStartWorkout = () => {
    setIsQuickLogMenuOpen(false);
    router.push('/workouts/live');
  };

  const handleLogMeal = () => {
    setIsQuickLogMenuOpen(false);
    setIsFastCaptureModalOpen(true);
  };

  const handleLogWeight = () => {
    setIsQuickLogMenuOpen(false);
    setIsProfileModalOpen(true);
  };

  const hasUnread = notifications.some((n) => n.unread);

  return (
    <>
      <header className="fixed top-0 left-0 lg:left-72 right-0 h-16 bg-background/85 backdrop-blur-md z-30 flex items-center justify-between gap-2 px-4 sm:px-6 lg:px-8 border-b border-outline-variant/80">
        {/* Left: Mobile Menu Trigger + Breadcrumbs */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {onMenuClick && (
            <button
              type="button"
              onClick={onMenuClick}
              aria-label="Apri menu di navigazione"
              className="lg:hidden p-2 -ml-1 rounded-xl text-on-surface hover:bg-surface-container border border-transparent hover:border-outline-variant transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}

          <nav
            aria-label="Percorso pagina"
            className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-on-surface-variant min-w-0 truncate"
          >
            {cleanBreadcrumbs.map((crumb, idx) => {
              const isLast = idx === cleanBreadcrumbs.length - 1;
              return (
                <React.Fragment key={`${crumb}-${idx}`}>
                  {idx > 0 && (
                    <span className="text-outline shrink-0" aria-hidden="true">
                      /
                    </span>
                  )}
                  <span
                    className={`truncate ${
                      isLast
                        ? 'text-primary font-semibold'
                        : idx === 0
                        ? 'text-on-surface font-medium hidden sm:inline'
                        : 'text-on-surface-variant'
                    }`}
                  >
                    {crumb}
                  </span>
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        {/* Right: Mode Toggle, Theme Toggle, Quick Log, Notifications & Profile */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <ExperienceModeToggle variant="compact" />
          <ThemeToggle variant="compact" />

          {/* Quick Log Action Dropdown */}
          <div className="relative" ref={quickLogRef}>
            <button
              type="button"
              onClick={() => {
                if (onQuickLog) {
                  onQuickLog();
                } else {
                  setIsQuickLogMenuOpen((open) => !open);
                }
              }}
              className="flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Registra</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-80 hidden sm:inline shrink-0" />
            </button>

            {isQuickLogMenuOpen && (
              <div className="absolute right-0 mt-2 w-60 bg-surface-container-low border border-outline-variant rounded-xl shadow-lg py-1.5 z-50">
                <div className="px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-outline border-b border-outline-variant/60">
                  Registrazione Rapida
                </div>
                <button
                  type="button"
                  onClick={handleStartWorkout}
                  className="w-full px-3.5 py-2.5 text-left text-xs text-on-surface hover:bg-surface-container flex items-center gap-3 transition-colors cursor-pointer"
                >
                  <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                    <Dumbbell className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-semibold text-on-surface">Allenamento</div>
                    <div className="text-[11px] text-on-surface-variant">
                      Avvia una nuova sessione
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleLogMeal}
                  className="w-full px-3.5 py-2.5 text-left text-xs text-on-surface hover:bg-surface-container flex items-center gap-3 transition-colors cursor-pointer"
                >
                  <div className="p-1.5 rounded-lg bg-tertiary-container text-on-tertiary-container">
                    <Utensils className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-semibold text-on-surface">Pasto o Snack</div>
                    <div className="text-[11px] text-on-surface-variant">
                      Aggiungi alimento o ricetta
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleLogWeight}
                  className="w-full px-3.5 py-2.5 text-left text-xs text-on-surface hover:bg-surface-container flex items-center gap-3 transition-colors cursor-pointer"
                >
                  <div className="p-1.5 rounded-lg bg-secondary-container text-on-secondary-container">
                    <Scale className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-semibold text-on-surface">Peso e Profilo</div>
                    <div className="text-[11px] text-on-surface-variant">
                      Aggiorna peso corporeo
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Alerts & Notifications Dropdown */}
          <div className="relative" ref={notificationsRef}>
            <button
              type="button"
              aria-label="Notifiche"
              onClick={() => setIsNotificationsOpen((open) => !open)}
              className="relative p-2 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-transparent hover:border-outline-variant transition-colors cursor-pointer"
            >
              <Bell className="w-[18px] h-[18px]" />
              {hasUnread && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-primary" />
              )}
            </button>

            {isNotificationsOpen && (
              <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-surface-container-low border border-outline-variant rounded-xl shadow-lg py-2 z-50">
                <div className="flex items-center justify-between px-4 py-2 border-b border-outline-variant/60">
                  <span className="text-xs font-semibold text-on-surface">
                    Aggiornamenti
                  </span>
                  {notifications.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearNotifications}
                      className="text-[11px] text-on-surface-variant hover:text-error flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Pulisci</span>
                    </button>
                  )}
                </div>

                <div className="max-h-64 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <div className="py-8 px-4 text-center">
                      <CheckCircle className="w-6 h-6 text-primary/60 mx-auto mb-2" />
                      <p className="text-xs text-on-surface font-medium">
                        Nessuna notifica
                      </p>
                      <p className="text-[11px] text-on-surface-variant mt-0.5">
                        Tutto è aggiornato e in ordine.
                      </p>
                    </div>
                  ) : (
                    notifications.map((item) => (
                      <div
                        key={item.id}
                        className="px-4 py-3 hover:bg-surface-container/60 transition-colors border-b border-outline-variant/40 last:border-b-0"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-xs font-semibold text-on-surface">
                            {item.title}
                          </h4>
                          <span className="text-[11px] text-outline shrink-0">
                            {item.timestamp}
                          </span>
                        </div>
                        <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* User Mini Avatar */}
          <button
            type="button"
            onClick={handleOpenProfile}
            aria-label="Impostazioni profilo"
            title={user?.email ? `Profilo: ${user.email}` : 'Profilo Utente'}
            className="w-9 h-9 rounded-full bg-primary/15 border border-primary/25 hover:border-primary flex items-center justify-center font-label-data-sm text-xs font-bold text-primary transition-colors cursor-pointer shrink-0"
          >
            {user?.email ? user.email.slice(0, 2).toUpperCase() : 'HK'}
          </button>
        </div>
      </header>

      {/* Global Profile Settings Modal */}
      <ProfileSettingsModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
      />

      {/* Global Advanced Fast Capture Modal */}
      <AdvancedFastCaptureModal
        isOpen={isFastCaptureModalOpen}
        onClose={() => setIsFastCaptureModalOpen(false)}
      />
    </>
  );
}
