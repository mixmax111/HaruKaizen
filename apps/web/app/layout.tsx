import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "../lib/auth-context";
import { ExperienceModeProvider } from "../lib/experience-mode-context";
import { ThemeProvider } from "../lib/theme-context";
import { QueryProvider } from "./providers";

export const metadata: Metadata = {
  title: "HaruKaizen — Allenamento, Nutrizione & Benessere Consapevole",
  description:
    "Il tuo diario personale per allenamenti, nutrizione e progressi fisici. Semplice, privato e guidato dal miglioramento continuo.",
};

const themeInitScript = `(function(){try{var t=localStorage.getItem('harukaizen-theme');var r=document.documentElement;r.classList.remove('light','dark','light-sage');r.classList.add(t==='dark'?'dark':'light');}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="it" className="light" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400..700&family=JetBrains+Mono:wght@400..700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen antialiased bg-background text-on-surface font-sans selection:bg-primary/20 selection:text-on-surface overflow-x-hidden">
        <QueryProvider>
          <ThemeProvider>
            <AuthProvider>
              <ExperienceModeProvider>{children}</ExperienceModeProvider>
            </AuthProvider>
          </ThemeProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
