import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowRight, FileSpreadsheet, CheckCircle2, ShieldCheck, Menu, X, Database, BarChart3, Droplet, Scale, ListChecks, Compass, Lock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoLink } from "@/components/brand/Logo";
import { Reveal } from "@/components/landing/Reveal";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "FISFIN | Finance et Suivi Financier" },
      { name: "description", content: "FISFIN transforme vos balances mensuelles en indicateurs financiers clairs. Votre gestion, simplifiée." },
      { property: "og:title", content: "FISFIN | Finance et Suivi Financier" },
      { property: "og:description", content: "Vos données comptables transformées en indicateurs clairs, pour les PME sénégalaises." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const links = [
  { href: "#decouvrir", label: "Découvrir FISFIN" },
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
        <LogoLink imgClassName="h-11" className="py-0.5" />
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
      <div id="mobile-menu" inert={!open} className={cn("grid overflow-hidden transition-[grid-template-rows] duration-200 lg:hidden", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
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
  return (
    <section id="top" className="fisfin-door-hero relative overflow-hidden bg-hero text-sidebar-foreground">
      <div className="fisfin-hero-atmosphere" aria-hidden="true" />
      <div className="relative mx-auto grid min-h-[760px] max-w-[1440px] items-center gap-5 px-5 pb-16 pt-32 md:px-8 md:pt-36 lg:grid-cols-[.88fr_1.12fr] lg:gap-0 lg:pb-20">
        <div id="decouvrir" className="relative z-20 flex min-w-0 flex-col items-start py-8 lg:py-0">
          <p className="animate-rise inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[.07] px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[.18em] text-white/70 sm:text-[11px]">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,.8)]" />
            Finance et suivi financier · PME
          </p>
          <h1 className="animate-rise mt-7 max-w-[11ch] text-[3.2rem] font-bold leading-[.99] tracking-[-.065em] [animation-delay:100ms] sm:text-6xl lg:text-[5.1rem]">
            Votre gestion,<br /><span className="text-white/55">simplifiée.</span>
          </h1>
          <p className="animate-rise mt-7 max-w-[49ch] text-base leading-8 text-white/65 [animation-delay:180ms] md:text-lg">
            Prenez place aux commandes de votre entreprise. FISFIN transforme vos balances mensuelles en une lecture claire de votre santé financière.
          </p>
          <div className="animate-rise mt-8 flex w-full flex-col gap-3 [animation-delay:260ms] sm:w-auto sm:flex-row">
            <Button asChild variant="brand" size="xl"><Link to="/auth" search={{ mode: "signup" }}>Entrer dans FISFIN<ArrowRight /></Link></Button>
            <Button asChild variant="nav" size="xl"><a href="#fonctionnalites">Explorer la plateforme</a></Button>
          </div>
          <div className="mt-10 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[.18em] text-white/45">
            <span className="h-px w-9 bg-white/30" /> Conçu pour les PME · Référentiel SYSCOHADA
          </div>
        </div>

        <div className="fisfin-cinema-wrap relative z-10 mx-auto w-full max-w-[760px] lg:-ml-5 lg:max-w-none" aria-label="Animation 3D illustrant l’ouverture d’un bureau où un dirigeant consulte FISFIN">
          <div className="fisfin-cinema-scene" role="img" aria-label="Une porte de bureau s’ouvre et révèle un dirigeant consultant son espace FISFIN.">
            <div className="fisfin-office-room">
              <div className="fisfin-office-window"><span /><span /><span /></div>
              <div className="fisfin-office-shelf"><i /><i /><i /><i /><b /></div>
              <div className="fisfin-office-light" />
              <div className="fisfin-office-floor" />
              <div className="fisfin-office-desk">
                <div className="fisfin-monitor">
                  <div className="fisfin-monitor-top"><span>FISFIN</span><i /><i /><i /></div>
                  <div className="fisfin-monitor-body">
                    <div className="fisfin-monitor-side"><b /><i /><i /><i /><i /></div>
                    <div className="fisfin-monitor-content">
                      <strong>Vue financière</strong>
                      <small>Suivi de votre entreprise</small>
                      <div className="fisfin-monitor-panels"><i /><i /><i /></div>
                      <div className="fisfin-monitor-chart"><b /><b /><b /><b /><b /><b /><b /></div>
                      <small className="fisfin-monitor-caption">Données de votre espace</small>
                    </div>
                  </div>
                </div>
                <div className="fisfin-desk-leg fisfin-desk-leg-left" />
                <div className="fisfin-desk-leg fisfin-desk-leg-right" />
                <div className="fisfin-desk-object" />
              </div>
              <div className="fisfin-executive">
                <div className="fisfin-executive-head"><span /></div>
                <div className="fisfin-executive-body"><i /></div>
                <div className="fisfin-executive-arm" />
                <div className="fisfin-executive-chair" />
              </div>
              <div className="fisfin-office-plant"><i /><i /><i /><b /></div>
            </div>
            <div className="fisfin-door-frame"><div className="fisfin-door-depth" /><div className="fisfin-door-leaf"><span className="fisfin-door-inset" /><span className="fisfin-door-handle" /><span className="fisfin-door-plaque">FISFIN</span></div></div>
            <div className="fisfin-cinema-vignette" />
            <div className="fisfin-cinema-caption"><span className="fisfin-caption-dot" /> UN NOUVEL ESPACE DE CLARTÉ FINANCIÈRE</div>
          </div>
          <p className="mt-4 text-center text-[10px] tracking-wide text-white/35">Une expérience immersive de l’univers FISFIN</p>
        </div>
      </div>
      <a href="#fonctionnalites" className="fisfin-scroll-cue" aria-label="Faire défiler vers les fonctionnalités"><span />Défiler pour découvrir</a>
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
  const checkpoints = [
    { n: "01", title: "Importer", text: "Transmettez la balance de votre entreprise au format Excel ou CSV." },
    { n: "02", title: "Contrôler", text: "Vérifiez les colonnes, les comptes et l’équilibre avant validation." },
    { n: "03", title: "Conserver", text: "Chaque période validée reste identifiable et consultable dans l’historique." },
  ];
  return (
    <section id="fonctionnalites" className="scroll-mt-24 bg-background py-20 md:py-24">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 md:px-8 lg:grid-cols-[1fr_1fr]">
        <Reveal>
          <StepLabel n="1" label="Comprendre" />
          <h2 className="mt-5 text-3xl font-extrabold text-navy md:text-4xl">Votre balance devient une base de lecture financière.</h2>
          <p className="mt-5 text-lg leading-relaxed text-muted-foreground">
            La balance rassemble l’information comptable de votre entreprise. FISFIN l’organise pour faciliter le suivi de votre activité, sans modifier les données d’origine.
          </p>
          <ul className="mt-7 space-y-3">
            {["Import Excel et CSV avec association des colonnes", "Contrôles de cohérence avant tout calcul", "Aucune correction silencieuse des données source"].map((item) => (
              <li key={item} className="flex items-start gap-3 text-navy"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />{item}</li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={80}>
          <div className="rounded-2xl border bg-card p-6 shadow-card md:p-8">
            <p className="text-xs font-semibold uppercase tracking-[.16em] text-primary">Un processus contrôlé</p>
            <div className="mt-6 space-y-5">
              {checkpoints.map((item, index) => (
                <div key={item.n} className="flex gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent font-display text-sm font-bold text-primary">{item.n}</span>
                  <div className="min-w-0">
                    <h3 className="font-bold text-navy">{item.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-7 rounded-xl border border-success/20 bg-success/5 p-4 text-sm leading-relaxed text-navy">
              Les données importées restent la référence. Les indicateurs ne sont calculés qu’après les contrôles requis.
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* B. Analyser */
function Analyze() {
  const families = [
    { icon: BarChart3, t: "Rentabilité", d: "Chiffre d’affaires, marges, EBE, résultat net et capacité d’autofinancement." },
    { icon: Droplet, t: "Liquidité", d: "Lecture des actifs circulants et des engagements à court terme." },
    { icon: ShieldCheck, t: "Solvabilité", d: "Autonomie financière, endettement et structure des ressources." },
    { icon: Scale, t: "Équilibre financier", d: "FRNG, besoin en fonds de roulement et trésorerie nette." },
  ];
  return (
    <section className="relative overflow-hidden bg-sidebar-gradient py-20 text-sidebar-foreground md:py-24">
      <div className="pointer-events-none absolute inset-0 bg-grid-faint opacity-40" />
      <div className="relative mx-auto max-w-7xl px-5 md:px-8">
        <Reveal className="max-w-3xl">
          <p className="flex items-center gap-3 text-sm font-semibold uppercase tracking-widest text-sidebar-muted"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-sidebar-accent font-display text-sidebar-foreground">2</span>Analyser</p>
          <h2 className="mt-5 text-3xl font-extrabold md:text-4xl">Des indicateurs utiles, fondés sur vos données.</h2>
          <p className="mt-5 text-lg leading-relaxed text-sidebar-muted">FISFIN structure la lecture de votre situation financière. Chaque résultat dépend des informations réellement disponibles et les limites de calcul sont signalées clairement.</p>
        </Reveal>
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {families.map((family, index) => (
            <Reveal key={family.t} delay={index * 45}>
              <div className="flex h-full items-start gap-4 rounded-2xl border border-sidebar-border bg-sidebar-accent/35 p-5 transition-colors hover:bg-sidebar-accent/60 md:p-6">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground"><family.icon className="h-5 w-5" /></span>
                <div><h3 className="font-bold">{family.t}</h3><p className="mt-1 text-sm leading-relaxed text-sidebar-muted">{family.d}</p></div>
              </div>
            </Reveal>
          ))}
        </div>
        <Reveal className="mt-7">
          <p className="text-sm leading-relaxed text-sidebar-muted">Lorsqu’une donnée nécessaire manque, l’indicateur est signalé comme non calculable. FISFIN ne remplace jamais une information absente par une valeur fictive.</p>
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
  const trace = [
    ["La règle", "La formule ou le contrôle appliqué."],
    ["La source", "Les comptes et les données mobilisés."],
    ["La période", "L’exercice et la période concernés."],
    ["Les limites", "Les réserves liées aux informations disponibles."],
  ];
  return (
    <section className="bg-background py-20 md:py-24">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 md:px-8 lg:grid-cols-[1fr_1fr]">
        <Reveal className="order-2 lg:order-1">
          <div className="rounded-2xl border bg-card p-6 shadow-card md:p-8">
            <p className="text-xs font-semibold uppercase tracking-[.16em] text-primary">Lecture des résultats</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {trace.map(([title, description]) => <div key={title} className="border-l-2 border-primary/25 pl-3"><h3 className="text-sm font-bold text-navy">{title}</h3><p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p></div>)}
            </div>
            <div className="mt-6 rounded-xl bg-muted/60 p-4 text-sm leading-relaxed text-muted-foreground">Une alerte de gestion attire l’attention sur un point précis. Elle ne constitue ni un audit ni une certification comptable.</div>
          </div>
        </Reveal>
        <Reveal className="order-1 lg:order-2" delay={70}>
          <StepLabel n="3" label="Interpréter" />
          <h2 className="mt-5 text-3xl font-extrabold text-navy md:text-4xl">Des résultats compréhensibles et traçables.</h2>
          <p className="mt-5 text-lg leading-relaxed text-muted-foreground">Chaque indicateur est accompagné de son statut. Vous distinguez les résultats exploitables, les points à vérifier et les calculs impossibles faute de données suffisantes.</p>
          <ul className="mt-7 grid gap-3 sm:grid-cols-2">
            {statuses.map((status) => <li key={status.l} className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm text-navy"><span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", status.c)} />{status.l}</li>)}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

/* D. Décider */
function Decide() {
  const capabilities = [
    { icon: Compass, title: "Suivre les périodes", text: "Retrouvez les balances validées et observez l’évolution de votre situation au fil de l’exercice." },
    { icon: ListChecks, title: "Repérer les points d’attention", text: "Identifiez les indicateurs à surveiller et les contrôles qui demandent une vérification." },
    { icon: Database, title: "Préparer vos échanges", text: "Appuyez vos décisions sur une lecture structurée et documentée de vos données financières." },
  ];
  return (
    <section className="bg-card py-20 md:py-24">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <div className="grid items-start gap-10 lg:grid-cols-[.9fr_1.1fr]">
          <Reveal>
            <StepLabel n="4" label="Décider" />
            <h2 className="mt-5 text-3xl font-extrabold text-navy md:text-4xl">Une vision claire pour éclairer vos décisions.</h2>
            <p className="mt-5 text-lg leading-relaxed text-muted-foreground">FISFIN vous aide à mieux comprendre les équilibres de votre entreprise et à préparer vos échanges avec votre expert-comptable ou votre partenaire financier. La décision reste la vôtre.</p>
          </Reveal>
          <div className="grid gap-3">
            {capabilities.map((item, index) => (
              <Reveal key={item.title} delay={index * 45}>
                <div className="flex items-start gap-4 rounded-2xl border bg-background p-5 md:p-6">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-primary"><item.icon className="h-5 w-5" /></span>
                  <div><h3 className="font-bold text-navy">{item.title}</h3><p className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.text}</p></div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* Notre approche */
function Approach() {
  const steps = [
    { t: "Créez votre entreprise", d: "Raison sociale, forme juridique, secteur et exercice comptable.", live: true },
    { t: "Importez votre balance", d: "Fichier Excel ou CSV, contrôlé ligne par ligne.", live: true },
    { t: "Consultez vos indicateurs", d: "Indicateurs financiers, diagnostics et historique des périodes.", live: true },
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
                <span className={cn("mt-3 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium", s.live ? "bg-success/15 text-navy" : "bg-secondary text-secondary-foreground")}>{s.live ? "Disponible" : "Bientôt disponible"}</span>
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

/* Vision produit : le suivi financier au fil de l'exercice */
function Vision() {
  return (
    <section className="bg-card py-24 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">Un suivi continu</p>
          <h2 className="mt-4 text-3xl font-extrabold text-navy md:text-4xl">Votre situation financière, mois après mois.</h2>
          <p className="mt-4 text-lg text-muted-foreground">Une balance validée devient un point de repère fiable. FISFIN conserve chaque période et permet de suivre l'évolution de votre entreprise sans additionner des soldes qui ne doivent pas l'être.</p>
        </Reveal>
        <div className="mt-14 grid gap-6 md:grid-cols-2">
          <Reveal>
            <div className="flex h-full flex-col rounded-2xl border bg-background p-7 shadow-card">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-primary"><FileSpreadsheet className="h-6 w-6" /></span>
              <h3 className="mt-5 text-xl font-bold text-navy">Une base comptable contrôlée</h3>
              <p className="mt-2 text-muted-foreground">Importez votre balance Excel ou CSV. Vérifiez les colonnes, les comptes et les équilibres avant de valider une version conservée dans l'historique.</p>
              <p className="mt-auto pt-5 text-sm font-medium text-primary">Import, contrôles et versionnement disponibles.</p>
            </div>
          </Reveal>
          <Reveal delay={100}>
            <div className="flex h-full flex-col rounded-2xl border bg-background p-7 shadow-card">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-primary"><BarChart3 className="h-6 w-6" /></span>
              <h3 className="mt-5 text-xl font-bold text-navy">Une lecture financière évolutive</h3>
              <p className="mt-2 text-muted-foreground">Retrouvez vos indicateurs, diagnostics et alertes, puis comparez les périodes lorsque les données nécessaires sont disponibles.</p>
              <p className="mt-auto pt-5 text-sm font-medium text-primary">Résultats liés aux données réellement importées.</p>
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
            <p className="mt-4 max-w-xl leading-relaxed text-sidebar-muted">Créez votre espace, ajoutez votre entreprise et commencez à structurer le suivi de votre santé financière.</p>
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
          <p className="mx-auto max-w-xl text-center text-xs leading-relaxed text-muted-foreground">© {new Date().getFullYear()} FISFIN. Les analyses produites ne constituent ni un audit ni une certification comptable.</p>
        </div>
      </footer>
    </div>
  );
}
