import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowRight, ArrowUpRight, FileSpreadsheet, ShieldCheck, Scale,
  LockKeyhole, Menu, X, BarChart3, CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoLink } from "@/components/brand/Logo";
import { Reveal } from "@/components/landing/Reveal";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "FISFIN | Finance et Suivi Financier" },
      { name: "description", content: "FISFIN accompagne les PME dans le suivi de leur santé financière à partir de leurs balances mensuelles." },
      { property: "og:title", content: "FISFIN | Finance et Suivi Financier" },
      { property: "og:description", content: "Une lecture claire et structurée de votre situation financière, mois après mois." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const navLinks = [
  { href: "#solution", label: "La solution" },
  { href: "#methode", label: "La méthode" },
  { href: "#engagements", label: "Nos engagements" },
];

function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <header className={cn(
      "fixed inset-x-0 top-0 z-50 border-b transition-all duration-300",
      scrolled || open ? "border-border bg-card/95 shadow-card backdrop-blur" : "border-transparent bg-card"
    )}>
      <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between gap-6 px-5 md:px-8">
        <LogoLink imgClassName="h-11" className="py-0.5" />
        <nav className="hidden items-center gap-2 lg:flex" aria-label="Navigation principale">
          {navLinks.map((item) => (
            <a key={item.href} href={item.href} className="rounded-md px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {item.label}
            </a>
          ))}
        </nav>
        <div className="hidden items-center gap-3 lg:flex">
          <Button asChild variant="outline" className="h-10 px-5"><Link to="/auth">Se connecter</Link></Button>
          <Button asChild variant="brand" className="h-10 px-5"><Link to="/auth" search={{ mode: "signup" }}>Créer mon espace<ArrowUpRight /></Link></Button>
        </div>
        <button
          type="button"
          className="flex h-10 w-10 items-center justify-center rounded-md text-navy transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? "Fermer le menu" : "Ouvrir le menu"}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      <div id="mobile-menu" inert={!open} className={cn("grid overflow-hidden transition-[grid-template-rows] duration-300 lg:hidden", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="min-h-0">
          <nav className="flex flex-col gap-1 border-t px-5 pb-5 pt-3" aria-label="Navigation mobile">
            {navLinks.map((item) => (
              <a key={item.href} href={item.href} onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-navy hover:bg-accent">{item.label}</a>
            ))}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button asChild variant="outline" className="h-11"><Link to="/auth">Connexion</Link></Button>
              <Button asChild variant="brand" className="h-11"><Link to="/auth" search={{ mode: "signup" }}>Créer un espace</Link></Button>
            </div>
          </nav>
        </div>
      </div>
    </header>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-[0.19em] text-primary">{children}</p>;
}

function Hero() {
  return (
    <section className="relative overflow-hidden bg-[#f3f5f7] pt-28 text-navy md:pt-36">
      <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[35%] border-l border-[#dce2e8] xl:block" />
      <div className="relative mx-auto grid max-w-7xl gap-12 px-5 pb-20 md:px-8 md:pb-28 lg:grid-cols-[1.12fr_.88fr] lg:items-center lg:gap-20">
        <div className="max-w-3xl">
          <Eyebrow>Finance et suivi financier · PME</Eyebrow>
          <h1 className="mt-7 max-w-[15ch] font-display text-[2.75rem] font-semibold leading-[1.08] tracking-[-0.045em] sm:text-5xl lg:text-[4.35rem]">
            La clarté financière, au rythme de votre entreprise.
          </h1>
          <p className="mt-7 max-w-[58ch] text-base leading-8 text-[#526174] md:text-lg">
            FISFIN accompagne les PME dans le suivi de leur santé financière. À partir de vos balances mensuelles, retrouvez vos indicateurs clés et comprenez l’évolution de votre entreprise tout au long de l’exercice.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Button asChild variant="brand" size="xl"><Link to="/auth" search={{ mode: "signup" }}>Créer mon espace<ArrowRight /></Link></Button>
            <Button asChild variant="outline" size="xl"><a href="#solution">Découvrir FISFIN</a></Button>
          </div>
          <div className="mt-12 flex flex-wrap items-center gap-x-7 gap-y-3 border-t border-[#d7dee5] pt-6 text-xs font-medium tracking-wide text-[#627184]">
            <span>Référentiel SYSCOHADA</span>
            <span className="hidden h-1 w-1 rounded-full bg-[#9aa8b7] sm:block" />
            <span>Suivi mensuel</span>
            <span className="hidden h-1 w-1 rounded-full bg-[#9aa8b7] sm:block" />
            <span>Accès sécurisé</span>
          </div>
        </div>

        <div className="relative lg:pl-8">
          <div className="relative overflow-hidden bg-[#132b43] px-7 py-8 text-white shadow-[0_24px_60px_rgba(16,36,58,0.16)] sm:px-10 sm:py-10">
            <div className="absolute right-0 top-0 h-full w-2 border-l border-white/10 bg-white/[0.025]" />
            <div className="flex items-center justify-between border-b border-white/15 pb-5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#a8bbce]">FISFIN / Présentation</span>
              <span className="font-mono text-xs text-[#829bb3]">01 — 04</span>
            </div>
            <div className="py-12 sm:py-16">
              <p className="font-display text-5xl font-semibold tracking-[-0.06em] sm:text-6xl">F.</p>
              <div className="mt-8 h-px w-16 bg-[#91abc4]" />
              <h2 className="mt-7 max-w-[13ch] font-display text-2xl font-medium leading-snug tracking-tight sm:text-3xl">
                Une lecture structurée de votre situation financière.
              </h2>
              <p className="mt-5 max-w-[35ch] text-sm leading-7 text-[#bdcbd8]">
                De la donnée comptable à l’analyse, avec une méthode lisible et des résultats rattachés à vos données.
              </p>
            </div>
            <div className="flex items-center justify-between border-t border-white/15 pt-5 text-[10px] font-medium uppercase tracking-[0.16em] text-[#9fb2c5]">
              <span>Finance · Analyse · Suivi</span>
              <span>SYSCOHADA</span>
            </div>
          </div>
          <p className="mt-4 text-right text-[11px] tracking-wide text-[#718093]">Une approche conçue pour le suivi des PME.</p>
        </div>
      </div>
    </section>
  );
}

const capabilities = [
  {
    number: "01",
    icon: FileSpreadsheet,
    title: "Une base comptable structurée",
    description: "Importez votre balance mensuelle et vérifiez les données avant leur prise en compte. Les informations sources restent distinctes des résultats calculés.",
  },
  {
    number: "02",
    icon: BarChart3,
    title: "Des indicateurs pour piloter",
    description: "Retrouvez les principaux indicateurs de rentabilité, de liquidité, de structure financière et d’équilibre, à partir des données disponibles.",
  },
  {
    number: "03",
    icon: Scale,
    title: "Une lecture dans la durée",
    description: "Conservez l’historique de vos périodes et comparez l’évolution de votre situation financière au fil de l’exercice.",
  },
];

function Solution() {
  return (
    <section id="solution" className="scroll-mt-24 bg-background py-24 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <Reveal className="max-w-2xl">
          <Eyebrow>La solution</Eyebrow>
          <h2 className="mt-5 font-display text-3xl font-semibold leading-tight tracking-[-0.035em] text-navy md:text-4xl">
            Transformer les données comptables en repères de gestion.
          </h2>
          <p className="mt-5 text-lg leading-8 text-muted-foreground">
            La comptabilité décrit l’activité. FISFIN en organise la lecture financière pour vous aider à suivre les équilibres et à mieux préparer vos décisions.
          </p>
        </Reveal>
        <div className="mt-14 grid gap-px border-y border-border bg-border md:grid-cols-3">
          {capabilities.map((item) => (
            <Reveal key={item.number} className="h-full">
              <article className="flex h-full flex-col bg-background px-6 py-8 md:px-7 md:py-9">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-[#8492a2]">{item.number}</span>
                  <item.icon className="h-5 w-5 text-primary" strokeWidth={1.7} />
                </div>
                <h3 className="mt-9 max-w-[17ch] font-display text-xl font-semibold leading-snug text-navy">{item.title}</h3>
                <p className="mt-4 text-sm leading-7 text-muted-foreground">{item.description}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

const method = [
  { number: "01", title: "Importer", text: "Déposez la balance de la période au format pris en charge." },
  { number: "02", title: "Vérifier", text: "Examinez les contrôles et les éventuelles anomalies avant validation." },
  { number: "03", title: "Analyser", text: "Consultez les indicateurs calculables et les éléments à examiner." },
];

function Method() {
  return (
    <section id="methode" className="scroll-mt-24 bg-[#edf1f4] py-24 md:py-28">
      <div className="mx-auto grid max-w-7xl gap-14 px-5 md:px-8 lg:grid-cols-[.85fr_1.15fr]">
        <Reveal className="max-w-xl">
          <Eyebrow>La méthode</Eyebrow>
          <h2 className="mt-5 font-display text-3xl font-semibold leading-tight tracking-[-0.035em] text-navy md:text-4xl">
            Un processus clair. Des résultats maîtrisés.
          </h2>
          <p className="mt-5 text-base leading-8 text-[#5c6b7c]">
            Chaque analyse commence par une donnée comptable importée, contrôlée et validée. FISFIN ne remplace pas votre comptabilité : la plateforme en facilite l’exploitation financière.
          </p>
          <div className="mt-8 flex items-start gap-3 border-l-2 border-primary pl-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <p className="text-sm leading-6 text-[#526174]">Un indicateur n’est présenté que lorsque les données nécessaires à son calcul sont disponibles.</p>
          </div>
        </Reveal>
        <div className="border-y border-[#cfd7df]">
          {method.map((item, index) => (
            <Reveal key={item.number} delay={index * 70}>
              <div className="grid grid-cols-[3.5rem_1fr] gap-4 border-b border-[#cfd7df] py-7 last:border-b-0 sm:grid-cols-[4.5rem_1fr_auto] sm:items-center">
                <span className="font-mono text-sm text-[#8291a1]">{item.number}</span>
                <div>
                  <h3 className="font-display text-xl font-semibold text-navy">{item.title}</h3>
                  <p className="mt-1 max-w-xl text-sm leading-6 text-[#627184]">{item.text}</p>
                </div>
                <ArrowUpRight className="hidden h-5 w-5 text-primary sm:block" strokeWidth={1.6} />
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

const commitments = [
  {
    icon: ShieldCheck,
    title: "Des résultats traçables",
    text: "Les calculs s’appuient sur les données importées et les règles de traitement appliquées. Les limites de l’analyse restent visibles.",
  },
  {
    icon: LockKeyhole,
    title: "Des espaces cloisonnés",
    text: "Les données de chaque entreprise sont réservées aux utilisateurs qui disposent des autorisations nécessaires.",
  },
  {
    icon: FileSpreadsheet,
    title: "Un référentiel identifié",
    text: "La lecture financière s’appuie sur les principes et la nomenclature du référentiel SYSCOHADA.",
  },
];

function Commitments() {
  return (
    <section id="engagements" className="scroll-mt-24 bg-background py-24 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <div className="grid gap-12 lg:grid-cols-[.8fr_1.2fr]">
          <Reveal className="max-w-md">
            <Eyebrow>Nos engagements</Eyebrow>
            <h2 className="mt-5 font-display text-3xl font-semibold leading-tight tracking-[-0.035em] text-navy md:text-4xl">
              La confiance commence par la qualité de la donnée.
            </h2>
            <p className="mt-5 text-base leading-8 text-muted-foreground">
              Une analyse utile doit être compréhensible, cohérente et rattachée à une source identifiable. C’est le cadre dans lequel FISFIN a été conçu.
            </p>
          </Reveal>
          <div className="divide-y divide-border border-y border-border">
            {commitments.map((item, index) => (
              <Reveal key={item.title} delay={index * 70}>
                <div className="grid gap-4 py-6 sm:grid-cols-[3rem_1fr] sm:gap-6">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-primary"><item.icon className="h-5 w-5" strokeWidth={1.7} /></span>
                  <div>
                    <h3 className="font-display text-lg font-semibold text-navy">{item.title}</h3>
                    <p className="mt-2 max-w-2xl text-sm leading-7 text-muted-foreground">{item.text}</p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="bg-[#edf1f4] px-5 py-20 md:px-8 md:py-24">
      <Reveal>
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-8 bg-[#132b43] px-7 py-10 text-white sm:px-10 md:flex-row md:items-center md:px-14 md:py-12">
          <div className="max-w-2xl">
            <Eyebrow>FISFIN · Finance et Suivi Financier</Eyebrow>
            <h2 className="mt-4 font-display text-2xl font-semibold leading-tight tracking-[-0.03em] sm:text-3xl">
              Donnez un cadre à votre suivi financier.
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-7 text-[#bdcbd8]">
              Créez votre espace et commencez à suivre la situation financière de votre entreprise, période après période.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
            <Button asChild variant="brand" size="xl"><Link to="/auth" search={{ mode: "signup" }}>Créer mon espace<ArrowRight /></Link></Button>
            <Button asChild variant="nav" size="xl"><Link to="/auth">Se connecter</Link></Button>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

function Landing() {
  return (
    <div className="fisfin-public-site min-h-screen overflow-x-clip bg-background">
      <Nav />
      <main>
        <Hero />
        <Solution />
        <Method />
        <Commitments />
        <FinalCta />
      </main>
      <footer className="border-t bg-card">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-4 px-5 py-9 text-center md:px-8">
          <LogoLink surface={false} imgClassName="h-12" />
          <p className="max-w-xl text-xs leading-relaxed text-muted-foreground">
            © {new Date().getFullYear()} FISFIN. Les analyses produites ne constituent ni un audit ni une certification comptable.
          </p>
        </div>
      </footer>
    </div>
  );
}
