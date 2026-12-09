import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowRight, ArrowUpRight, CalendarClock, FileSpreadsheet, ShieldCheck, Menu, X, Database, BarChart3, Droplet, Scale, ListChecks, Compass, Lock, LayoutDashboard, Building2, CalendarRange, Upload, History,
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
  { href: "#suivi", label: "Suivi financier" },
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
  const previewNav = [
    { icon: LayoutDashboard, label: "Tableau de bord", active: true },
    { icon: Building2, label: "Mes entreprises" },
    { icon: CalendarRange, label: "Exercices comptables" },
    { icon: FileSpreadsheet, label: "Balances mensuelles" },
    { icon: BarChart3, label: "Analyse financière" },
  ];

  return (
    <section id="top" className="fisfin-hero relative isolate overflow-hidden bg-hero px-5 pb-20 pt-36 text-sidebar-foreground md:px-8 md:pb-28 md:pt-44">
      <div className="pointer-events-none absolute inset-0 bg-grid-faint opacity-60 [mask-image:linear-gradient(180deg,black,transparent_88%)]" />
      <div className="relative mx-auto flex max-w-5xl flex-col items-center text-center">
        <div className="animate-rise flex w-full flex-col items-center">
          <p className="inline-flex items-center gap-2 rounded-full border border-sidebar-border bg-sidebar-accent/60 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-sidebar-muted sm:text-xs">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            Le pilotage financier des PME
          </p>
          <h1 className="mt-8 max-w-none font-display text-[2.8rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-6xl lg:text-[4.35rem]">
            Votre gestion, <span className="text-gradient-brand">simplifiée.</span>
          </h1>
          <p className="mx-auto mt-7 max-w-3xl text-base leading-[1.8] text-sidebar-muted md:text-lg">
            FISFIN accompagne les PME dans le suivi de leur santé financière. Importez votre balance chaque mois, retrouvez vos indicateurs clés et comprenez l’évolution de votre entreprise tout au long de l’exercice.
          </p>
          <div className="mt-9 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
            <Button asChild variant="brand" size="xl" className="group">
              <Link to="/auth" search={{ mode: "signup" }}>Créer mon espace<ArrowUpRight className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></Link>
            </Button>
            <Button asChild variant="nav" size="xl">
              <a href="#suivi">Découvrir le suivi financier</a>
            </Button>
          </div>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-sidebar-muted">
            <span className="inline-flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-success" />Conçu pour les PME sénégalaises</span>
            <span className="hidden h-1 w-1 rounded-full bg-sidebar-muted/50 sm:block" />
            <span>Référentiel SYSCOHADA</span>
          </div>
        </div>

        <div className="animate-rise mt-16 w-full max-w-6xl overflow-hidden rounded-2xl border border-white/15 bg-background text-foreground shadow-[0_32px_100px_rgba(2,12,32,.35)] [animation-delay:160ms]">
          <div className="flex h-11 items-center justify-between border-b bg-card px-4 sm:px-5">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#F28B82]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#FDD663]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#81C995]" />
            </div>
            <span className="text-[10px] font-medium tracking-wide text-muted-foreground sm:text-xs">Espace de travail FISFIN</span>
            <span className="w-10" />
          </div>
          <div className="grid min-h-[390px] grid-cols-1 text-left sm:grid-cols-[180px_1fr] md:grid-cols-[215px_1fr]">
            <aside className="hidden flex-col bg-sidebar-gradient p-4 text-sidebar-foreground sm:flex md:p-5">
              <div className="mb-6 flex items-center gap-2.5 border-b border-sidebar-border/70 pb-5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sidebar-primary text-xs font-bold text-sidebar-primary-foreground">F</span>
                <span className="font-display text-base font-bold tracking-tight">FISFIN</span>
              </div>
              <p className="mb-3 px-2 text-[9px] font-semibold uppercase tracking-[.16em] text-sidebar-muted">Espace entreprise</p>
              <nav className="space-y-1">
                {previewNav.map((item) => (
                  <div key={item.label} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[10px] font-medium md:text-xs", item.active ? "bg-sidebar-primary text-sidebar-primary-foreground" : "text-sidebar-foreground/75")}>
                    <item.icon className="h-3.5 w-3.5 shrink-0" />{item.label}
                  </div>
                ))}
              </nav>
              <div className="mt-auto rounded-xl border border-sidebar-border bg-sidebar-accent/40 p-3">
                <p className="text-[9px] uppercase tracking-wider text-sidebar-muted">FISFIN</p>
                <p className="mt-1 text-xs font-semibold">Votre gestion, simplifiée.</p>
              </div>
            </aside>

            <div className="min-w-0 bg-muted/35 p-4 sm:p-5 md:p-7">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Tableau de bord</p>
                  <h3 className="mt-1 text-lg font-bold tracking-tight text-navy sm:text-xl">Votre espace financier</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Retrouvez les informations essentielles de votre entreprise.</p>
                </div>
                <span className="rounded-lg border bg-card px-3 py-2 text-[10px] font-medium text-muted-foreground">Entreprise · Exercice</span>
              </div>

              <div className="grid gap-3 md:grid-cols-[1.25fr_.75fr]">
                <div className="rounded-xl border bg-card p-4 shadow-sm sm:p-5">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-primary"><FileSpreadsheet className="h-4 w-4" /></span>
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold text-navy">Votre suivi financier mensuel</h4>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Importez votre balance comptable pour actualiser votre suivi et préparer l’analyse de la période.</p>
                    </div>
                  </div>
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed bg-muted/40 p-3">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground"><Upload className="h-4 w-4 text-primary" />Importer une balance</div>
                    <span className="rounded-md bg-primary px-3 py-2 text-[10px] font-semibold text-primary-foreground">Accéder aux imports</span>
                  </div>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-sm sm:p-5">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-primary" />
                    <h4 className="text-sm font-semibold text-navy">Dernières activités</h4>
                  </div>
                  <div className="mt-4 space-y-3">
                    {["Import de balance", "Contrôle des données", "Analyse financière"].map((label, i) => (
                      <div key={label} className="flex items-center gap-2.5 border-b pb-3 last:border-0 last:pb-0">
                        <span className="h-2 w-2 rounded-full bg-primary/60" />
                        <span className="text-[11px] text-muted-foreground">{label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border bg-card p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-navy"><BarChart3 className="h-4 w-4 text-primary" />Analyse financière</div>
                  <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">Indicateurs de rentabilité, liquidité, solvabilité et équilibre financier.</p>
                </div>
                <div className="rounded-xl border bg-card p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-navy"><ShieldCheck className="h-4 w-4 text-primary" />Contrôles et fiabilité</div>
                  <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">Des données vérifiées et des résultats présentés avec leurs limites.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
        <p className="mt-4 text-[10px] tracking-wide text-sidebar-muted/75">Aperçu de l’espace FISFIN · Interface indicative</p>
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
    <section id="suivi" className="scroll-mt-24 bg-background py-24 md:py-28">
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
