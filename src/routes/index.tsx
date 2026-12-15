import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowDownRight, ArrowRight, Check, Menu, X, ShieldCheck, FileSpreadsheet, Activity, LockKeyhole, Layers3, ChartNoAxesCombined } from "lucide-react";
import { Logo, LogoLink } from "@/components/brand/Logo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "FISFIN | Finance et Suivi Financier" },
      { name: "description", content: "FISFIN accompagne les PME dans le suivi de leur santé financière. Votre gestion, simplifiée." },
      { property: "og:title", content: "FISFIN | Finance et Suivi Financier" },
      { property: "og:description", content: "Importez votre balance chaque mois. Comprenez l’évolution de votre entreprise." },
    ],
  }),
  component: Landing,
});

const navigation = [
  { href: "#plateforme", label: "La plateforme" },
  { href: "#lecture", label: "Lecture financière" },
  { href: "#fiabilite", label: "Fiabilité" },
];

function SiteNav() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 32);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return (
    <header className={cn("fisfin-x-nav", scrolled && "is-scrolled")}>
      <div className="fisfin-x-nav-inner">
        <LogoLink imgClassName="h-14" className="fisfin-x-logo py-0" surface={false} />
        <nav className="fisfin-x-links" aria-label="Navigation principale">
          {navigation.map((item) => <a key={item.href} href={item.href}>{item.label}</a>)}
        </nav>
        <div className="fisfin-x-actions">
          <Link className="fisfin-x-login" to="/auth">Connexion</Link>
          <Link className="fisfin-x-cta fisfin-x-cta-small" to="/auth" search={{ mode: "signup" }}>Créer mon espace <ArrowRight size={15} /></Link>
        </div>
        <button className="fisfin-x-menu" aria-label={menuOpen ? "Fermer le menu" : "Ouvrir le menu"} aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}>
          {menuOpen ? <X /> : <Menu />}
        </button>
      </div>
      {menuOpen && <nav className="fisfin-x-mobile">
        {navigation.map((item) => <a key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>{item.label}</a>)}
        <Link to="/auth" onClick={() => setMenuOpen(false)}>Connexion</Link>
        <Link to="/auth" search={{ mode: "signup" }} onClick={() => setMenuOpen(false)}>Créer mon espace <ArrowRight size={15} /></Link>
      </nav>}
    </header>
  );
}

function DataMonument() {
  return (
    <div className="fisfin-x-monument" aria-label="Composition abstraite représentant les données financières organisées dans le temps" role="img">
      <div className="fisfin-x-monument-grid" />
      <div className="fisfin-x-axis fisfin-x-axis-a" />
      <div className="fisfin-x-axis fisfin-x-axis-b" />
      <div className="fisfin-x-orbit fisfin-x-orbit-one" />
      <div className="fisfin-x-orbit fisfin-x-orbit-two" />
      <div className="fisfin-x-column fisfin-x-column-one"><i /><i /><i /><i /><i /></div>
      <div className="fisfin-x-column fisfin-x-column-two"><i /><i /><i /><i /><i /><i /></div>
      <div className="fisfin-x-column fisfin-x-column-three"><i /><i /><i /><i /></div>
      <div className="fisfin-x-column fisfin-x-column-four"><i /><i /><i /><i /><i /></div>
      <div className="fisfin-x-monument-core"><Logo className="fisfin-x-hero-logo" /></div>
      <div className="fisfin-x-monument-label label-top">01 / DONNÉES</div>
      <div className="fisfin-x-monument-label label-bottom">12 MOIS / 1 VISION</div>
      <div className="fisfin-x-monument-cross">+</div>
    </div>
  );
}

function Hero() {
  return (
    <section className="fisfin-x-hero">
      <div className="fisfin-x-hero-topline"><span>FINANCE & SUIVI FINANCIER</span><span>CONÇU POUR LES PME · SYSCOHADA</span></div>
      <div className="fisfin-x-hero-grid">
        <div className="fisfin-x-hero-copy">
          <p className="fisfin-x-kicker"><span /> LE PILOTAGE FINANCIER, AUTREMENT</p>
          <h1><span>Votre gestion,</span><br /><em>simplifiée.</em></h1>
          <p className="fisfin-x-lead">FISFIN accompagne les PME dans le suivi de leur santé financière. Importez votre balance chaque mois, retrouvez vos indicateurs clés et comprenez l’évolution de votre entreprise tout au long de l’exercice.</p>
          <div className="fisfin-x-hero-actions">
            <Link className="fisfin-x-cta" to="/auth" search={{ mode: "signup" }}>Découvrir mon espace <ArrowRight size={17} /></Link>
            <a className="fisfin-x-textlink" href="#plateforme">Explorer FISFIN <ArrowDownRight size={17} /></a>
          </div>
          <div className="fisfin-x-proofline"><ShieldCheck size={16} /><span>Vos données restent privées et isolées par entreprise.</span></div>
        </div>
        <DataMonument />
      </div>
      <div className="fisfin-x-hero-bottom"><span>01 / 04</span><span>UNE LECTURE CLAIRE. CHAQUE MOIS.</span><a href="#plateforme">DÉFILER <ArrowDownRight size={14} /></a></div>
    </section>
  );
}

function IntroBand() {
  return (
    <section className="fisfin-x-intro" id="plateforme">
      <div className="fisfin-x-section-index"><span>02</span><i /></div>
      <div className="fisfin-x-intro-main">
        <p className="fisfin-x-kicker dark"><span /> UN OUTIL CONÇU AUTOUR DE VOS DONNÉES</p>
        <h2>Une seule base.<br /><em>Une vision qui évolue.</em></h2>
      </div>
      <div className="fisfin-x-intro-aside">
        <p>La balance mensuelle devient le point de départ de votre suivi financier. FISFIN organise les informations comptables pour vous aider à lire la situation de votre entreprise, période après période.</p>
        <a href="#lecture" className="fisfin-x-round-link" aria-label="Voir les indicateurs"><ArrowDownRight /></a>
      </div>
    </section>
  );
}

function ProcessSection() {
  const steps = [
    { n: "01", title: "Importer", text: "Transmettez la balance de votre entreprise au format Excel ou CSV, pour la période concernée.", icon: FileSpreadsheet },
    { n: "02", title: "Contrôler", text: "Vérifiez les colonnes, les comptes, les équilibres et les anomalies avant toute validation.", icon: ShieldCheck },
    { n: "03", title: "Analyser", text: "Retrouvez les indicateurs calculables à partir des données réellement disponibles.", icon: ChartNoAxesCombined },
  ];
  return (
    <section className="fisfin-x-process">
      <div className="fisfin-x-process-head">
        <p className="fisfin-x-kicker"><span /> UN PARCOURS MAÎTRISÉ</p>
        <p className="fisfin-x-process-note">De la donnée comptable à une lecture financière structurée.</p>
      </div>
      <div className="fisfin-x-process-list">
        {steps.map((step) => <article className="fisfin-x-process-row" key={step.n}>
          <span className="fisfin-x-step-no">{step.n}</span>
          <step.icon className="fisfin-x-step-icon" strokeWidth={1.4} />
          <h3>{step.title}</h3>
          <p>{step.text}</p>
          <ArrowDownRight className="fisfin-x-step-arrow" />
        </article>)}
      </div>
    </section>
  );
}

function ReadingSection() {
  const indicators = [
    { no: "01", title: "Rentabilité", text: "Chiffre d’affaires, marges, EBE, résultat net et capacité d’autofinancement." },
    { no: "02", title: "Équilibre financier", text: "Fonds de roulement, besoin en fonds de roulement et trésorerie nette." },
    { no: "03", title: "Liquidité", text: "Lecture des actifs circulants et des engagements à court terme." },
    { no: "04", title: "Structure financière", text: "Autonomie financière, endettement et capacité de financement." },
  ];
  return (
    <section className="fisfin-x-reading" id="lecture">
      <div className="fisfin-x-reading-aside">
        <div className="fisfin-x-section-index light"><span>03</span><i /></div>
        <p className="fisfin-x-kicker"><span /> COMPRENDRE LES ÉQUILIBRES</p>
        <h2>Les chiffres<br />prennent <em>sens.</em></h2>
        <p className="fisfin-x-reading-desc">Des indicateurs financiers organisés par grandes familles pour rendre votre situation plus lisible. Chaque résultat dépend de la qualité et de la disponibilité des données sources.</p>
        <div className="fisfin-x-reading-foot"><Activity size={16} /> AUCUNE DONNÉE FICTIVE. AUCUN CALCUL MASQUÉ.</div>
      </div>
      <div className="fisfin-x-indicators">
        {indicators.map((item) => <article className="fisfin-x-indicator" key={item.no}>
          <span>{item.no}</span><div><h3>{item.title}</h3><p>{item.text}</p></div><ArrowRight size={18} />
        </article>)}
      </div>
    </section>
  );
}

function ReliabilitySection() {
  const principles = [
    { icon: LockKeyhole, title: "Données protégées", text: "Les espaces d’entreprise sont isolés. Les données importées restent privées." },
    { icon: Layers3, title: "Historique maîtrisé", text: "Chaque version validée reste identifiable et consultable dans son historique." },
    { icon: Check, title: "Contrôles explicites", text: "Les anomalies bloquantes et les points à vérifier sont signalés avant validation." },
  ];
  return (
    <section className="fisfin-x-reliability" id="fiabilite">
      <div className="fisfin-x-reliability-heading">
        <div className="fisfin-x-section-index"><span>04</span><i /></div>
        <div><p className="fisfin-x-kicker dark"><span /> LA CONFIANCE SE CONSTRUIT</p><h2>La rigueur n’est<br />pas une option.</h2></div>
      </div>
      <div className="fisfin-x-principles">
        {principles.map((item) => <article key={item.title}>
          <item.icon size={22} strokeWidth={1.5} />
          <h3>{item.title}</h3><p>{item.text}</p>
        </article>)}
      </div>
    </section>
  );
}

function ClosingSection() {
  return (
    <section className="fisfin-x-closing">
      <div className="fisfin-x-closing-mark">F.</div>
      <div><p className="fisfin-x-kicker"><span /> VOTRE ENTREPRISE, VOTRE CAP</p><h2>Voyez plus clair.<br /><em>Avancez mieux.</em></h2></div>
      <div className="fisfin-x-closing-action">
        <p>Commencez à suivre la santé financière de votre entreprise, mois après mois.</p>
        <Link className="fisfin-x-cta" to="/auth" search={{ mode: "signup" }}>Créer mon espace FISFIN <ArrowRight size={17} /></Link>
      </div>
    </section>
  );
}

function Landing() {
  return (
    <div className="fisfin-x-site">
      <SiteNav />
      <main>
        <Hero />
        <IntroBand />
        <ProcessSection />
        <ReadingSection />
        <ReliabilitySection />
        <ClosingSection />
      </main>
      <footer className="fisfin-x-footer">
        <LogoLink imgClassName="fisfin-x-footer-logo h-9" surface={false} />
        <span>FINANCE ET SUIVI FINANCIER</span>
        <span>© {new Date().getFullYear()} FISFIN · VOTRE GESTION, SIMPLIFIÉE.</span>
        <Link to="/auth">Accéder à mon espace <ArrowRight size={14} /></Link>
      </footer>
    </div>
  );
}
