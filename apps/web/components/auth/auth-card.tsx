'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { ThemeToggle } from '../layout/theme-toggle';

interface AuthCardProps {
  title: string;
  subtitle?: string;
  terminalNodeId?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function AuthCard({
  title,
  subtitle = 'Il tuo diario personale per allenamento e nutrizione',
  children,
  footer,
}: AuthCardProps) {
  return (
    <div className="min-h-screen relative flex flex-col items-center justify-center p-4 sm:p-6 bg-background text-on-surface overflow-x-hidden font-sans selection:bg-primary/20 selection:text-on-surface">
      {/* Subtle Botanical Ambient Wash */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[620px] h-[360px] bg-primary/10 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-80px] right-[-60px] w-[420px] h-[300px] bg-secondary/10 blur-[120px] rounded-full" />
      </div>

      {/* Top Navigation & Theme Toggle */}
      <div className="relative z-10 w-full max-w-lg flex items-center justify-between mb-4 px-1">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Torna alla home</span>
        </Link>
        <ThemeToggle variant="compact" />
      </div>

      {/* Serene Zen Card */}
      <div className="relative z-10 w-full max-w-lg bg-surface-container-low border border-outline-variant rounded-2xl p-6 sm:p-8 shadow-sm">
        {/* Brand & Title */}
        <div className="text-center mb-6">
          <Link href="/" className="inline-flex items-center gap-2.5 group mb-4">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-lg transition-transform group-hover:scale-105">
              <span aria-hidden="true">🌸</span>
            </div>
            <span className="font-display font-semibold text-xl tracking-tight text-on-surface">
              HaruKaizen
            </span>
          </Link>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-on-surface">
            {title}
          </h1>
          <p className="text-sm text-on-surface-variant mt-1.5">
            {subtitle}
          </p>
        </div>

        {/* Form Body */}
        {children}

        {/* Footer */}
        {footer && (
          <div className="mt-6 pt-5 border-t border-outline-variant/80 text-center text-xs text-on-surface-variant">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
