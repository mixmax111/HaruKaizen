import Link from 'next/link';
import {
  Dumbbell,
  UtensilsCrossed,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  Leaf,
  TrendingUp,
  HeartHandshake,
} from 'lucide-react';
import { ThemeToggle } from '../components/layout/theme-toggle';

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-on-surface flex flex-col selection:bg-primary/20 selection:text-on-surface overflow-x-hidden">
      {/* Subtle Botanical Ambient Wash */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        <div className="absolute -top-44 left-1/2 -translate-x-1/2 w-[680px] h-[360px] bg-primary/10 blur-[130px] rounded-full" />
        <div className="absolute top-[40%] -right-32 w-[420px] h-[320px] bg-secondary/10 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-80px] -left-32 w-[420px] h-[320px] bg-tertiary/10 blur-[120px] rounded-full" />
      </div>

      {/* Top Header */}
      <header className="sticky top-0 z-20 w-full border-b border-outline-variant/80 bg-background/85 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <Link href="/" className="flex items-center gap-2 sm:gap-2.5 shrink-0 group">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-base sm:text-lg shrink-0 transition-transform group-hover:scale-105">
              <span aria-hidden="true">🌸</span>
            </div>
            <div className="flex flex-col">
              <span className="font-display font-semibold text-base sm:text-lg tracking-tight text-on-surface whitespace-nowrap">
                HaruKaizen
              </span>
              <span className="hidden sm:block text-[10px] text-on-surface-variant tracking-wide -mt-0.5">
                改善 • Benessere Consapevole
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-on-surface-variant">
            <a href="#pilastri" className="hover:text-primary transition-colors">
              Pilastri
            </a>
            <a href="#anteprima" className="hover:text-primary transition-colors">
              Esperienza
            </a>
            <a href="#kaizen" className="hover:text-primary transition-colors">
              Metodo Kaizen
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <ThemeToggle variant="compact" />
            <Link
              href="/login"
              className="px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-on-surface-variant hover:text-on-surface transition-colors whitespace-nowrap"
            >
              Accedi
            </Link>
            <Link
              href="/register"
              className="px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-on-primary bg-primary hover:bg-primary-container rounded-xl transition-colors shadow-sm flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Inizia ora</span>
              <ArrowRight className="w-3.5 h-3.5 hidden sm:inline" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1">
        {/* Hero Section */}
        <section className="pt-14 pb-12 sm:pt-24 sm:pb-16 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface-container-low border border-outline-variant text-primary text-xs font-semibold mb-6 shadow-sm">
            <Leaf className="w-3.5 h-3.5" />
            <span>改善 • Miglioramento continuo, giorno dopo giorno</span>
          </div>

          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight leading-[1.12] text-on-surface mb-6">
            <span>Allenati con costanza.</span>
            <span className="block text-primary mt-1">Nutriti con equilibrio.</span>
          </h1>

          <p className="max-w-2xl mx-auto text-base sm:text-lg text-on-surface-variant leading-relaxed mb-9">
            Il tuo spazio personale, calmo e senza rumore per registrare allenamenti,
            curare la nutrizione e osservare i tuoi progressi con l&apos;aiuto del Coach AI.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 max-w-md mx-auto">
            <Link
              href="/register"
              className="w-full sm:w-auto px-7 py-3.5 rounded-xl font-semibold text-sm text-on-primary bg-primary hover:bg-primary-container transition-colors shadow-sm flex items-center justify-center gap-2 group"
            >
              <span>Inizia ora</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/login"
              className="w-full sm:w-auto px-7 py-3.5 rounded-xl font-semibold text-sm text-on-surface bg-surface-container-low hover:bg-surface-container border border-outline-variant transition-colors flex items-center justify-center"
            >
              Accedi al tuo diario
            </Link>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 text-xs text-on-surface-variant font-medium">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-primary" />
              <span>Pensato per la costanza quotidiana</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-secondary" />
              <span>Spazio privato e senza pubblicità</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-tertiary" />
              <span>Supporto mobile offline-first</span>
            </div>
          </div>
        </section>

        {/* 3 Clean Zen Cards */}
        <section id="pilastri" className="py-10 sm:py-14 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Card 1: Allenamento */}
            <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-7 shadow-sm flex flex-col justify-between gap-6 transition-all hover:border-primary/40">
              <div>
                <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mb-5">
                  <Dumbbell className="w-5 h-5" />
                </div>
                <h2 className="font-display text-xl font-semibold text-on-surface mb-2">
                  Allenamento
                </h2>
                <p className="text-sm text-on-surface-variant leading-relaxed">
                  Organizza le tue schede, registra serie, ripetizioni e carichi con un timer di recupero essenziale e zero distrazioni.
                </p>
              </div>

              <div className="rounded-xl bg-surface-container p-4 border border-outline-variant/60">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-on-surface">Spinta &amp; Parte Alta</span>
                  <span className="font-label-data-sm text-primary font-medium">Completato</span>
                </div>
                <div className="text-xs text-on-surface-variant font-label-data-sm">
                  Panca Piana • 4 × 6 • 85 kg
                </div>
                <div className="mt-3 h-1.5 w-full rounded-full bg-surface-container-highest overflow-hidden">
                  <div className="h-full w-4/5 rounded-full bg-primary" />
                </div>
              </div>
            </div>

            {/* Card 2: Nutrizione & Macro */}
            <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-7 shadow-sm flex flex-col justify-between gap-6 transition-all hover:border-tertiary/50">
              <div>
                <div className="w-11 h-11 rounded-xl bg-tertiary-container border border-tertiary/25 flex items-center justify-center text-on-tertiary-container mb-5">
                  <UtensilsCrossed className="w-5 h-5" />
                </div>
                <h2 className="font-display text-xl font-semibold text-on-surface mb-2">
                  Nutrizione &amp; Macro
                </h2>
                <p className="text-sm text-on-surface-variant leading-relaxed">
                  Tieni traccia dei pasti quotidiani, crea le tue ricette e monitora calorie e macronutrienti con semplicità.
                </p>
              </div>

              <div className="rounded-xl bg-surface-container p-4 border border-outline-variant/60">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-on-surface">Equilibrio Giornaliero</span>
                  <span className="font-label-data-sm text-on-tertiary-container font-medium">
                    2.180 / 2.500 kcal
                  </span>
                </div>
                <div className="text-xs text-on-surface-variant font-label-data-sm">
                  P 160g • C 235g • G 65g
                </div>
                <div className="mt-3 h-1.5 w-full rounded-full bg-surface-container-highest overflow-hidden">
                  <div className="h-full w-[86%] rounded-full bg-tertiary" />
                </div>
              </div>
            </div>

            {/* Card 3: Progressi & Coach AI */}
            <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-7 shadow-sm flex flex-col justify-between gap-6 transition-all hover:border-secondary/50">
              <div>
                <div className="w-11 h-11 rounded-xl bg-secondary-container border border-secondary/25 flex items-center justify-center text-on-secondary-container mb-5">
                  <Sparkles className="w-5 h-5" />
                </div>
                <h2 className="font-display text-xl font-semibold text-on-surface mb-2">
                  Progressi &amp; Coach AI
                </h2>
                <p className="text-sm text-on-surface-variant leading-relaxed">
                  Osserva l&apos;andamento di peso, misure e foto nel tempo, ricevendo indicazioni pratiche dal tuo Coach AI.
                </p>
              </div>

              <div className="rounded-xl bg-surface-container p-4 border border-outline-variant/60">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-on-surface">Consiglio Kaizen</span>
                  <span className="font-label-data-sm text-on-secondary-container font-medium">
                    -0,4 kg / sett
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  Ritmo regolare e buon recupero: mantieni i carichi attuali questa settimana.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Serene Experience Overview */}
        <section id="anteprima" className="py-12 sm:py-16 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto">
          <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-6 sm:p-10 shadow-sm">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 space-y-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Progettato per durare
                </span>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-on-surface">
                  Chiarezza visiva al primo sguardo, sia di giorno che di sera.
                </h2>
                <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed">
                  La palette Washi &amp; Matcha riduce l&apos;affaticamento visivo e mette in risalto ciò che conta davvero:
                  la tua energia, i tuoi allenamenti e la serenità delle tue abitudini.
                </p>
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div className="rounded-xl bg-surface-container p-3.5 border border-outline-variant/60">
                    <div className="flex items-center gap-2 text-primary font-semibold text-xs mb-1">
                      <TrendingUp className="w-4 h-4" />
                      <span>Trend reali</span>
                    </div>
                    <p className="text-xs text-on-surface-variant">
                      Medie e progressioni chiare, senza rumore grafico.
                    </p>
                  </div>
                  <div className="rounded-xl bg-surface-container p-3.5 border border-outline-variant/60">
                    <div className="flex items-center gap-2 text-primary font-semibold text-xs mb-1">
                      <HeartHandshake className="w-4 h-4" />
                      <span>I tuoi dati</span>
                    </div>
                    <p className="text-xs text-on-surface-variant">
                      Esporta e gestisci i tuoi progressi in ogni momento.
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="rounded-2xl bg-background border border-outline-variant p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-outline-variant/70 pb-3">
                    <div>
                      <div className="text-xs text-on-surface-variant">Panoramica di oggi</div>
                      <div className="font-display text-lg font-semibold text-on-surface">
                        Equilibrio quotidiano
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                      In ritmo
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl bg-surface-container-low border border-outline-variant/70 p-3">
                      <div className="text-[11px] text-on-surface-variant">Calorie</div>
                      <div className="font-label-data-md font-semibold text-on-surface mt-0.5">
                        2.180
                      </div>
                      <div className="text-[11px] text-primary mt-0.5">su 2.500</div>
                    </div>
                    <div className="rounded-xl bg-surface-container-low border border-outline-variant/70 p-3">
                      <div className="text-[11px] text-on-surface-variant">Sessioni</div>
                      <div className="font-label-data-md font-semibold text-on-surface mt-0.5">
                        3 / 4
                      </div>
                      <div className="text-[11px] text-on-surface-variant mt-0.5">settimana</div>
                    </div>
                    <div className="rounded-xl bg-surface-container-low border border-outline-variant/70 p-3">
                      <div className="text-[11px] text-on-surface-variant">Peso</div>
                      <div className="font-label-data-md font-semibold text-on-surface mt-0.5">
                        74,2 kg
                      </div>
                      <div className="text-[11px] text-primary mt-0.5">stabile</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Kaizen Philosophy & Bottom CTA */}
        <section id="kaizen" className="py-12 sm:py-16 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto text-center">
          <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-8 sm:p-12 shadow-sm">
            <span className="text-2xl mb-3 inline-block" aria-hidden="true">
              🍵
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-on-surface mb-3">
              Pronto a iniziare con il giusto ritmo?
            </h2>
            <p className="text-sm sm:text-base text-on-surface-variant max-w-xl mx-auto mb-8 leading-relaxed">
              Crea il tuo profilo in un minuto e porta allenamento, nutrizione e progressi in un unico spazio ordinato.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5">
              <Link
                href="/register"
                className="w-full sm:w-auto px-8 py-3.5 rounded-xl font-semibold text-sm text-on-primary bg-primary hover:bg-primary-container transition-colors shadow-sm flex items-center justify-center gap-2"
              >
                <span>Inizia ora</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/login"
                className="w-full sm:w-auto px-8 py-3.5 rounded-xl font-semibold text-sm text-on-surface bg-surface-container hover:bg-surface-container-high border border-outline-variant transition-colors"
              >
                Accedi
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-outline-variant/80 py-8 px-4 sm:px-6 lg:px-8 text-xs text-on-surface-variant">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-medium">
            <span aria-hidden="true">🌸</span>
            <span className="text-on-surface font-semibold">HaruKaizen</span>
            <span>•</span>
            <span>改善 Miglioramento continuo</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
            <span>Allenamento, nutrizione e benessere in un unico diario</span>
            <Link
              href="/privacy"
              className="text-on-surface-variant hover:text-primary underline underline-offset-4 transition-colors"
            >
              Privacy Policy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
