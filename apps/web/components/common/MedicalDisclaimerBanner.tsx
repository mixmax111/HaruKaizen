'use client';

import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { PERSISTENT_MEDICAL_DISCLAIMER_IT } from '@harukaizen/shared';

interface MedicalDisclaimerBannerProps {
  className?: string;
}

export function MedicalDisclaimerBanner({ className = '' }: MedicalDisclaimerBannerProps) {
  return (
    <div
      data-testid="medical-disclaimer-banner"
      role="note"
      className={`flex items-start gap-2.5 rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-[11px] leading-relaxed text-on-surface-variant ${className}`}
    >
      <ShieldAlert size={14} className="mt-0.5 shrink-0 text-outline" aria-hidden="true" />
      <span>{PERSISTENT_MEDICAL_DISCLAIMER_IT}</span>
    </div>
  );
}
