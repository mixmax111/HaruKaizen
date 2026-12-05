'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import Link from 'next/link';

const emptySubscribe = () => () => {};

function getStoredTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  try {
    return window.localStorage.getItem('harukaizen-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function GlobalError({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
  retry?: () => void;
}) {
  const theme = useSyncExternalStore(
    emptySubscribe,
    getStoredTheme,
    () => 'light'
  );

  useEffect(() => {
    console.error(
      JSON.stringify({
        level: 'ERROR',
        context: 'NextJsGlobalErrorBoundary',
        message: error.message,
        digest: error.digest,
        stack: error.stack,
        timestamp: new Date().toISOString(),
      })
    );
  }, [error]);

  const isDark = theme === 'dark';
  const handleRetry = () => {
    if (retry) {
      retry();
    } else if (reset) {
      reset();
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  return (
    <html lang="it" className={isDark ? 'dark' : 'light'}>
      <body
        style={{
          backgroundColor: isDark ? '#151817' : '#F7F5F0',
          color: isDark ? '#EEF2EF' : '#1F2924',
          fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
          minHeight: '100vh',
          margin: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1.5rem',
        }}
      >
        <div
          style={{
            maxWidth: '28rem',
            width: '100%',
            borderRadius: '1.25rem',
            border: `1px solid ${isDark ? '#2F3834' : '#E4E0D6'}`,
            backgroundColor: isDark ? '#202523' : '#FFFFFF',
            padding: '2rem',
            textAlign: 'center',
            boxShadow: '0 8px 30px rgba(0, 0, 0, 0.06)',
          }}
        >
          <div
            style={{
              width: '3rem',
              height: '3rem',
              margin: '0 auto 1rem',
              borderRadius: '9999px',
              backgroundColor: isDark ? '#452424' : '#FCECEC',
              color: isDark ? '#E07A7A' : '#C75D5D',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.25rem',
              fontWeight: 700,
            }}
            aria-hidden="true"
          >
            !
          </div>
          <h2
            style={{
              margin: '0 0 0.5rem',
              fontSize: '1.375rem',
              fontWeight: 600,
              color: isDark ? '#EEF2EF' : '#1F2924',
            }}
          >
            Qualcosa non ha funzionato
          </h2>
          <p
            style={{
              margin: '0 0 1.5rem',
              fontSize: '0.875rem',
              lineHeight: 1.6,
              color: isDark ? '#A3B0A8' : '#5B6860',
            }}
          >
            Si è verificato un imprevisto durante il caricamento della pagina. Puoi riprovare subito o tornare alla schermata iniziale.
          </p>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.75rem',
              justifyContent: 'center',
            }}
          >
            <button
              type="button"
              onClick={handleRetry}
              style={{
                border: 'none',
                borderRadius: '0.75rem',
                backgroundColor: isDark ? '#73A88E' : '#4F7A65',
                color: isDark ? '#0F1F18' : '#FFFFFF',
                padding: '0.75rem 1.5rem',
                fontSize: '0.875rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Riprova
            </button>
            <Link
              href="/"
              style={{
                borderRadius: '0.75rem',
                border: `1px solid ${isDark ? '#2F3834' : '#E4E0D6'}`,
                backgroundColor: isDark ? '#1B1F1D' : '#F0EDE6',
                color: isDark ? '#EEF2EF' : '#1F2924',
                padding: '0.75rem 1.25rem',
                fontSize: '0.875rem',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              Torna alla Home
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
