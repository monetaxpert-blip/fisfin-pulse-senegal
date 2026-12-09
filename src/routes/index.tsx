import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowRight, ArrowUpRight, CalendarClock, FileSpreadsheet, ShieldCheck, Menu, X, Database, BarChart3, Droplet, Scale, ListChecks, Compass, Lock, Activity, Layers3, TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoLink } from "@/components/brand/Logo";
import { Reveal, useInView } from "@/components/landing/Reveal";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "FISFIN | Pilotage financier des PME" },
      { name: "description", content: "Suivez les performances de votre PME à partir de vos données comptables mensuelles. Des repères financiers clairs, construits selon le référentiel SYSCOHADA." },
      { property: "og:title", content: "FISFIN | Pilotage financier des PME" },
      { property: "og:description", content: "Le pilotage financier des PME sénégalaises, à partir de leurs données comptables." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const links = [
  { href: "#decouvrir", label: "La méthode" },
  { href: "#fonctionnalites", label: "Fonctionnalités" },
  { href: "#approche", label: "Notre approche" },
];

function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  return (
    <header className={cn("fixed inset-x-0 top-0 z-50 transition-[background-color,box-shadow,border-color] duration-300", scrolled || open ? "border-b bg-card/95 shadow-card backdrop-blur" : "border-b border-transparent bg-transparent")}>
      <div className="mx-auto grid h-[72px] max-w-7xl grid-cols-[auto_1fr_auto] items-center gap-4 px-5 md:px-8">
        <LogoLink tone={scrolled ? "dark" : "light"} surface={false} imgClassName="h-9 w-9" className="px-0 py-0" />
        <nav className="hidden items-center justify-center gap-1 lg:flex" aria-label="Navigation principale">
          {links.map((l) => (
            <a key={l.href} href={l.href} className={cn("inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", scrolled ? "text-navy hover:bg-accent hover:text-primary" : "text-sidebar-foreground/90 hover:bg-sidebar-accent hover:text-sidebar-foreground")}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="hidden items-center justify-end gap-2 lg:flex">
          <Button asChild variant={scrolled ? "outline" : "nav"} className="h-10 px-4"><Link to="/auth">Se connecter</Link></Button>
          <Button asChild variant="brand" className="h-10 px-5"><Link to="/auth" search={{ mode: "signup" }}>Créer un compte</Link></Button>
        </div>
        <button
          type="button"
          className={cn("col-start-3 flex h-11 w-11 items-center justify-center justify-self-end rounded-lg transition-colors lg:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", scrolled || open ? "text-navy hover:bg-accent" : "text-sidebar-foreground hover:bg-sidebar-accent")}
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? "Fermer le menu" : "Ouvrir le menu"}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>
      <div id="mobile-menu" inert={!open} className={cn("grid overflow-hidden transition-[grid-template-rows] duration-300 lg:hidden", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="min-h-0">
          <nav className="flex flex-col gap-1 px-5 pb-5 pt-1" aria-label="Navigation mobile">
            {links.map((l) => (
              <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="flex min-h-12 items-center rounded-lg px-3 text-base font-medium text-navy hover:bg-accent">{l.label}</a>
            ))}
            <div className="mt-3 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
              <Button asChild variant="outline" className="h-11"><Link to="/auth">Se connecter</Link></Button>
              <Button asChild variant="brand" className="h-11"><Link to="/auth" search={{ mode: "signup" }}>Créer un compte</Link></Button>
            </div>
          </nav>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  const stages = [
    { n: "01", icon: FileSpreadsheet, title: "Vos données", detail: "La balance comptable de chaque période." },
    { n: "02", icon: Activity, title: "Votre situation", detail: "Les équilibres financiers prennent forme." },
    { n: "03", icon: TrendingUp, title: "Vos décisions", detail: "Des repères concrets pour agir." },
  ];

  return (
    <section id="top" className="fisfin-hero relative isolate overflow-hidden bg-hero pb-20 pt-32 text-sidebar-foreground md:pb-28 md:pt-40">
      <div className="pointer-events-none absolute inset-0 bg-grid-faint opacity-60 [mask-image:linear-gradient(180deg,black,transparent_88%)]" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 md:px-8 lg:grid-cols-[1fr_.92fr] lg:gap-20">
        <div className="animate-rise">
          <p className="inline-flex items-center gap-2 rounded-full border border-sidebar-border bg-sidebar-accent/60 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-sidebar-muted sm:text-xs">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            Le pilotage financier, autrement
          </p>
          <h1 className="mt-8 max-w-[12ch] font-display text-[2.8rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-6xl lg:text-[4.35rem]">
            De vos chiffres à une <span className="text-gradient-brand">vision claire.</span>
          </h1>
          <p className="mt-7 max-w-xl text-base leading-[1.8] text-sidebar-muted md:text-lg">
            FISFIN aide les dirigeants de PME à suivre chaque mois leur activité, leur rentabilité et leurs équilibres financiers, à partir de leurs données comptables.
          </p>
          <div className="mt-9 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Button asChild variant="brand" size="xl" className="group">
              <Link to="/auth" search={{ mode: "signup" }}>Créer mon espace<ArrowUpRight className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></Link>
            </Button>
            <Button asChild variant="nav" size="xl">
              <a href="#decouvrir">Découvrir la méthode</a>
            </Button>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-sidebar-muted">
            <span className="inline-flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-success" />Conçu pour les PME sénégalaises</span>
            <span className="hidden h-1 w-1 rounded-full bg-sidebar-muted/50 sm:block" />
            <span>Référentiel SYSCOHADA</span>
          </div>
        </div>

        <div id="decouvrir" className="fisfin-hero-visual animate-rise scroll-mt-28 [animation-delay:160ms]">
          <div className="relative mx-auto max-w-[560px]">
            <div className="pointer-events-none absolute -inset-8 rounded-full bg-primary/20 blur-3xl" />
            <div className="relative overflow-hidden rounded-[30px] border border-white/15 bg-[linear-gradient(145deg,rgba(255,255,255,.105),rgba(255,255,255,.025))] p-6 shadow-[0_35px_100px_rgba(0,0,0,.28)] backdrop-blur-xl sm:p-8">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-sidebar-muted">La méthode FISFIN</p>
                  <h2 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">Une lecture en mouvement.</h2>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-white">
                  <Layers3 className="h-5 w-5" />
                </div>
              </div>

              <div className="relative mt-9 space-y-3">
                <div className="absolute bottom-10 left-[25px] top-10 w-px bg-gradient-to-b from-primary via-indigo-300/70 to-white/10" />
                {stages.map((stage, index) => (
                  <div key={stage.n} className="group relative flex items-center gap-4 rounded-2xl border border-white/10 bg-[#071a3d]/35 p-4 transition-all duration-300 hover:translate-x-1 hover:border-white/25 hover:bg-white/[.07] sm:p-5">
                    <div className="relative z-10 flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-[#132d58] text-blue-200 shadow-[0_8px_24px_rgba(0,0,0,.2)]">
                      <stage.icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-3">
                        <span className="font-display text-[11px] font-bold tracking-[.16em] text-blue-200/80">{stage.n}</span>
                        <span className="h-px w-5 bg-white/20" />
                        <p className="text-[10px] font-semibold uppercase tracking-[.15em] text-sidebar-muted">{index === 0 ? "Entrée" : index === 1 ? "Analyse" : "Action"}</p>
                      </div>
                      <h3 className="mt-1 font-display text-lg font-bold text-white sm:text-xl">{stage.title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-sidebar-muted">{stage.detail}</p>
                    </div>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-sidebar-muted/70 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                  </div>
                ))}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
                <span className="text-xs text-sidebar-muted">De la donnée à la décision</span>
                <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[.12em] text-blue-100">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" /> Une démarche structurée
                </span>
              </div>
            </div>
            <div className="absolute -bottom-5 -left-5 hidden rounded-2xl border border-white/15 bg-[#102746]/95 px-4 py-3 shadow-xl backdrop-blur md:block">
              <p className="text-[9px] font-semibold uppercase tracking-[.18em] text-sidebar-muted">Votre rythme</p>
              <p className="mt-1 font-display text-sm font-bold text-white">Chaque mois. Toute l’année.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function StepLabel({ n, label }: { n: string; label: string }) {
  return (
    <p className="flex items-center gap-3 text-sm font-semibold uppercase tracking-widest text-primary">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent font-display text-sm">{n}</span>{label}
    </p>
  );
}

/* A. Comprendre */
function Understand() {
  const stages = [
    { icon: FileSpreadsheet, title: "Rassembler", description: "Importer la balance de la période et identifier les colonnes utiles." },
    { icon: ShieldCheck, title: "Contrôler", description: "Vérifier l’équilibre, les comptes et les éventuelles anomalies." },
    { icon: BarChart3, title: "Structurer", description: "Organiser les données pour établir une lecture financière cohérente." },
  ];
  return (
    <section id="fonctionnalites" className="scroll-mt-24 bg-background py-24 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <div className="grid items-start gap-12 lg:grid-cols-[.9fr_1.1fr] lg:gap-20">
          <Reveal>
            <StepLabel n="1" label="Comprendre" />
            <h2 className="mt-5 text-3xl font-extrabold text-navy md:text-4xl">Partir des bons chiffres, avant de tirer des conclusions.</h2>
            <p className="mt-5 text-lg leading-relaxed text-muted-foreground">Une balance comptable rassemble beaucoup d’informations. FISFIN donne un cadre à leur lecture : les données sont contrôlées, les écarts sont visibles et les limites sont expliquées.</p>
          </Reveal>
          <div className="space-y-3">
            {stages.map((stage, index) => (
              <Reveal key={stage.title} delay={index * 90}>
                <div className="flex items-start gap-4 rounded-2xl border bg-card p-5 shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-elevated sm:p-6">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent text-primary"><stage.icon className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-3"><h3 className="font-bold text-navy">{stage.title}</h3><span className="text-xs font-semibold tabular-nums text-muted-foreground">0{index + 1}</span></div>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{stage.description}</p>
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

/* B. Analyser */
function Analyze() {
  const families = [
    { icon: BarChart3, title: "Rentabilité", detail: "Chiffre d’affaires, marges, valeur ajoutée et résultat." },
    { icon: Droplet, title: "Trésorerie", detail: "FRNG, besoin en fonds de roulement et trésorerie nette." },
    { icon: ShieldCheck, title: "Solvabilité", detail: "Autonomie financière et niveau d’endettement." },
    { icon: Scale, title: "Équilibre financier", detail: "Structure des ressources et équilibre entre emplois et financements." },
  ];
  return (
    <section className="relative overflow-hidden bg-sidebar-gradient py-24 text-sidebar-foreground md:py-28">
      <div className="pointer-events-none absolute inset-0 bg-grid-faint opacity-60" />
      <div className="relative mx-auto max-w-7xl px-5 md:px-8">
        <Reveal className="max-w-3xl">
          <p className="flex items-center gap-3 text-sm font-semibold uppercase tracking-widest text-sidebar-muted"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-sidebar-accent font-display text-sidebar-foreground">2</span>Analyser</p>
          <h2 className="mt-5 text-3xl font-extrabold md:text-4xl">Les indicateurs qui aident à lire la situation de l’entreprise.</h2>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-sidebar-muted">FISFIN organise l’analyse autour des grands équilibres financiers. Un indicateur n’est présenté que si les données nécessaires sont disponibles et suffisamment fiables.</p>
        </Reveal>
        <div className="mt-12 grid gap-3 sm:grid-cols-2">
          {families.map((family, index) => (
            <Reveal key={family.title} delay={index * 70}>
              <div className="group flex h-full items-start gap-4 rounded-2xl border border-sidebar-border bg-sidebar-accent/45 p-6 transition-all duration-300 hover:-translate-y-1 hover:bg-sidebar-accent">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground"><family.icon className="h-5 w-5" /></span>
                <div><h3 className="font-semibold">{family.title}</h3><p className="mt-1.5 text-sm leading-relaxed text-sidebar-muted">{family.detail}</p></div>
              </div>
            </Reveal>
          ))}
        </div>
        <Reveal className="mt-8">
          <div className="flex flex-col gap-3 rounded-2xl border border-sidebar-border bg-sidebar-accent/35 p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-semibold">Une lecture qui reste vérifiable.</p>
            <p className="text-sm text-sidebar-muted">Source des données · Période analysée · Limites du calcul</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* C. Interpréter */
function Interpret() {
  const statuses = [
    { c: "bg-success", l: "Calculé" },
    { c: "bg-muted-foreground", l: "Non calculable : données manquantes" },
    { c: "bg-warning", l: "À vérifier" },
    { c: "bg-destructive", l: "Bloqué par une anomalie" },
  ];
  return (
    <section className="bg-background py-24 md:py-28">
      <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 md:px-8 lg:grid-cols-[1.1fr_1fr]">
        <Reveal className="order-2 lg:order-1">
          <div className="rounded-2xl border bg-card p-6 shadow-elevated">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Exemple de diagnostic</p>
                <h3 className="mt-1 font-bold text-navy">Tension sur la trésorerie nette</h3>
              </div>
              <span className="shrink-0 rounded-full bg-warning/15 px-3 py-1 text-xs font-semibold text-navy">Attention</span>
            </div>
            <dl className="mt-5 grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
              <div><dt className="text-muted-foreground">Règle appliquée</dt><dd className="mt-0.5 font-medium text-navy">Trésorerie nette = FRNG − BFR</dd></div>
              <div><dt className="text-muted-foreground">Données utilisées</dt><dd className="mt-0.5 font-medium text-navy">Classes 1 à 5 de la balance</dd></div>
              <div><dt className="text-muted-foreground">Période</dt><dd className="mt-0.5 font-medium text-navy">Exercice sélectionné</dd></div>
              <div><dt className="text-muted-foreground">Limites</dt><dd className="mt-0.5 font-medium text-navy">Balance de clôture seule</dd></div>
            </dl>
            <p className="mt-5 rounded-xl bg-muted p-4 text-sm text-muted-foreground">Une alerte de gestion n'est pas une conclusion d'audit. Elle invite à examiner un point précis.</p>
          </div>
        </Reveal>
        <Reveal className="order-1 lg:order-2" delay={100}>
          <StepLabel n="3" label="Interpréter" />
          <h2 className="mt-5 text-3xl font-extrabold text-navy md:text-4xl">Des diagnostics traçables, jamais des verdicts.</h2>
          <p className="mt-5 text-lg text-muted-foreground">Chaque alerte indique la règle appliquée, les données mobilisées, la période concernée et les limites de l'analyse. Vous savez toujours d'où vient un résultat.</p>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2">
            {statuses.map((s) => (
              <li key={s.l} className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm text-navy"><span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", s.c)} />{s.l}</li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

/* D. Décider */
function Decide() {
  const outcomes = [
    { icon: Compass, title: "Comparer les périodes", detail: "Suivre l’évolution de l’activité et repérer les changements significatifs." },
    { icon: ListChecks, title: "Identifier les points sensibles", detail: "Repérer les postes qui pèsent sur la rentabilité ou la trésorerie." },
    { icon: Database, title: "Partager une base de discussion", detail: "Préparer des échanges structurés avec votre expert-comptable ou votre banquier." },
  ];
  return (
    <section className="bg-card py-24 md:py-28">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 md:px-8 lg:grid-cols-[.9fr_1.1fr] lg:gap-20">
        <Reveal>
          <StepLabel n="4" label="Décider" />
          <h2 className="mt-5 text-3xl font-extrabold text-navy md:text-4xl">Mieux comprendre la situation pour mieux préparer la suite.</h2>
          <p className="mt-5 text-lg leading-relaxed text-muted-foreground">FISFIN apporte des repères et des éléments de comparaison. L’outil éclaire votre réflexion ; la décision reste entre les mains du dirigeant.</p>
        </Reveal>
        <div className="space-y-3">
          {outcomes.map((outcome, index) => (
            <Reveal key={outcome.title} delay={index * 90}>
              <div className="flex items-start gap-4 rounded-2xl border bg-background p-5 transition-all hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-card sm:p-6">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-primary"><outcome.icon className="h-5 w-5" /></span>
                <div><h3 className="font-bold text-navy">{outcome.title}</h3><p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{outcome.detail}</p></div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* Notre approche */
function Approach() {
  const steps = [
    { t: "Créez votre compte", d: "Ouvrez votre espace personnel et sécurisez votre accès.", live: true },
    { t: "Rattachez votre entreprise", d: "Renseignez son identité et son exercice comptable.", live: true },
    { t: "Préparez le suivi mensuel", d: "Importez vos balances et vérifiez les données avant analyse.", live: false },
  ];
  const principles = [
    { i: Lock, t: "Données isolées", d: "Chaque entreprise n'est accessible qu'aux utilisateurs autorisés, contrôle appliqué côté serveur." },
    { i: ShieldCheck, t: "Aucun chiffre inventé", d: "Pas de valeur affichée sans donnée réelle derrière." },
    { i: ListChecks, t: "Référentiel SYSCOHADA", d: "Formules et seuils issus d'un référentiel documenté et traçable." },
  ];
  return (
    <section id="approche" className="scroll-mt-24 bg-background py-24 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">Notre approche</p>
          <h2 className="mt-4 text-3xl font-extrabold text-navy md:text-4xl">Comment fonctionne FISFIN</h2>
          <p className="mt-4 text-lg text-muted-foreground">Un parcours simple, construit par étapes, et une exigence constante de fiabilité.</p>
        </Reveal>
        <div className="relative mt-16 grid gap-10 md:grid-cols-3 md:gap-8">
          <div className="absolute left-6 right-6 top-6 hidden h-px bg-border md:block" aria-hidden />
          {steps.map((s, i) => (
            <Reveal key={s.t} delay={i * 120}>
              <div className="relative">
                <span className={cn("relative z-10 flex h-12 w-12 items-center justify-center rounded-full font-display text-lg font-bold shadow-card", s.live ? "bg-brand-gradient text-primary-foreground" : "border bg-card text-navy")}>{i + 1}</span>
                <h3 className="mt-5 text-lg font-bold text-navy">{s.t}</h3>
                <p className="mt-2 max-w-[34ch] text-muted-foreground">{s.d}</p>
                <span className={cn("mt-3 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium", s.live ? "bg-success/15 text-navy" : "bg-secondary text-secondary-foreground")}>{s.live ? "Disponible" : "En cours de déploiement"}</span>
              </div>
            </Reveal>
          ))}
        </div>
        <div className="mt-20 grid gap-px overflow-hidden rounded-2xl border bg-border md:grid-cols-3">
          {principles.map((p, i) => (
            <Reveal key={p.t} delay={i * 80} className="h-full">
              <div className="h-full bg-card p-7">
                <p.i className="h-6 w-6 text-primary" />
                <h3 className="mt-4 font-bold text-navy">{p.t}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{p.d}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* Vision produit : deux dimensions */
function Vision() {
  return (
    <section className="bg-card py-24 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <Reveal className="mx-auto max-w-3xl text-center">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">Un suivi dans la durée</p>
          <h2 className="mt-4 text-3xl font-extrabold text-navy md:text-4xl">Piloter chaque mois. Consolider à la clôture.</h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
            La performance d’une PME ne se lit pas une seule fois par an. FISFIN place le suivi périodique au cœur de la démarche, puis rapproche les résultats des documents de clôture.
          </p>
        </Reveal>
        <div className="mt-14 grid gap-6 md:grid-cols-2">
          <Reveal>
            <div className="flex h-full flex-col rounded-2xl border bg-background p-7 shadow-card">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-primary"><BarChart3 className="h-6 w-6" /></span>
              <p className="mt-5 text-xs font-semibold uppercase tracking-widest text-primary">Tout au long de l’exercice</p>
              <h3 className="mt-2 text-xl font-bold text-navy">Le suivi financier mensuel</h3>
              <p className="mt-3 leading-relaxed text-muted-foreground">À partir des balances périodiques : évolution de l’activité, structure financière, trésorerie et indicateurs de performance. Chaque période vient enrichir la lecture de l’exercice.</p>
            </div>
          </Reveal>
          <Reveal delay={100}>
            <div className="flex h-full flex-col rounded-2xl border border-dashed bg-background p-7">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-primary"><CalendarClock className="h-6 w-6" /></span>
              <p className="mt-5 text-xs font-semibold uppercase tracking-widest text-muted-foreground">À la clôture</p>
              <h3 className="mt-2 text-xl font-bold text-navy">La revue annuelle</h3>
              <p className="mt-3 leading-relaxed text-muted-foreground">Le bilan, le compte de résultat et les états des immobilisations permettent de rapprocher les données de suivi, de vérifier les écarts et de consolider l’analyse de l’exercice.</p>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="bg-background px-5 py-24 md:px-8">
      <Reveal>
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-hero px-6 py-14 text-center text-sidebar-foreground shadow-elevated md:px-16 md:py-16">
          <div className="pointer-events-none absolute inset-0 bg-grid-faint opacity-60" />
          <div className="relative mx-auto flex max-w-2xl flex-col items-center">
            <h2 className="text-3xl font-extrabold leading-tight md:text-4xl">Gardez le cap sur votre santé financière, chaque mois.</h2>
            <p className="mt-4 max-w-xl leading-relaxed text-sidebar-muted">Créez votre espace, rattachez votre entreprise et préparez le suivi de votre activité. FISFIN avance étape par étape, avec une priorité donnée à la fiabilité des données.</p>
            <div className="mt-8 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center">
              <Button asChild variant="brand" size="xl"><Link to="/auth" search={{ mode: "signup" }}>Créer un compte<ArrowRight /></Link></Button>
              <Button asChild variant="nav" size="xl"><Link to="/auth">Se connecter</Link></Button>
            </div>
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
        
        <Understand />
        <Analyze />
        <Interpret />
        <Decide />
        <Vision />
        <Approach />
        <FinalCta />
      </main>
      <footer className="border-t bg-card">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-4 px-5 py-10 text-center md:px-8">
          <LogoLink surface={false} imgClassName="h-14" />
          <p className="mx-auto max-w-xl text-center text-xs leading-relaxed text-muted-foreground">© {new Date().getFullYear()} FISFIN. FISFIN est un outil d’aide au pilotage. Les résultats doivent être appréciés au regard des données disponibles et de la situation réelle de l’entreprise.</p>
        </div>
      </footer>
    </div>
  );
}
