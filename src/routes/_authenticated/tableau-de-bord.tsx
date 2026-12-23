import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarRange,
  CheckCircle2,
  Landmark,
  LineChart as LineChartIcon,
  Printer,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useWorkspace } from "@/lib/workspace";
import { supabase } from "@/integrations/supabase/client";
import {
  buildDashboardSummary,
  financialStatusLabel,
  formatCompactCurrency,
  formatDashboardMetric,
  type DashboardImportRow,
} from "@/lib/accounting/dashboard-metrics";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({
    meta: [
      { title: "Tableau de bord | FISFIN" },
      { name: "description", content: "Tableau de bord financier SYSCOHADA de votre entreprise." },
      { property: "og:title", content: "Tableau de bord | FISFIN" },
      { property: "og:description", content: "Vue d'ensemble financière." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});



function Dashboard() {
  const ws = useWorkspace();
  const first = (ws.profile?.full_name || "").split(" ")[0];
  const [importRows, setImportRows] = useState<DashboardImportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);


  useEffect(() => {
    let active = true;
    async function loadDashboardData() {
      const companyId = ws.activeCompany?.id;
      const fiscalYearId = ws.activeFiscalYear?.id;
      if (!companyId || !fiscalYearId) {
        setImportRows([]);
        setLoadError(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError(null);
      const pageSize = 500;
      const allRows: DashboardImportRow[] = [];
      let offset = 0;
      while (active) {
        const { data, error } = await supabase
          .from("balance_imports")
          .select("id, file_name, status, version, is_reference, period_start, period_end, validated_at, summary")
          .eq("company_id", companyId)
          .eq("fiscal_year_id", fiscalYearId)
          .eq("balance_type", "mensuelle")
          .eq("amount_basis", "periodique")
          .in("status", ["brouillon", "analyse", "valide"])
          .order("period_end", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (!active) return;
        if (error) {
          setImportRows([]);
          setLoadError("La synthèse financière n’a pas pu être chargée.");
          setLoading(false);
          return;
        }
        const page = (data ?? []) as DashboardImportRow[];
        allRows.push(...page);
        if (page.length < pageSize) break;
        offset += pageSize;
      }
      if (!active) return;
      setImportRows(allRows);
      setLoading(false);
    }
    void loadDashboardData();
    return () => {
      active = false;
    };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id]);

  const summary = useMemo(() => buildDashboardSummary(importRows), [importRows]);
  // Keep all eight executive KPIs visible; missing inputs are shown explicitly, never hidden or replaced with zero.
  const readySnapshot = summary.latestSnapshot;
  const currencyLabel = ws.activeCompany?.currency === "XOF" ? "FCFA" : ws.activeCompany?.currency ?? "FCFA";


  if (ws.loading) {
    return (
      <div className="mx-auto max-w-6xl py-16">
        <div className="h-2 w-20 animate-pulse rounded bg-primary/20" />
        <p className="mt-4 text-sm text-muted-foreground">Préparation de votre espace financier…</p>
      </div>
    );
  }

  if (!ws.activeCompany) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader
          eyebrow="FISFIN / CONFIGURATION"
          title={`Bienvenue${first ? `, ${first}` : ""}.`}
          subtitle="Votre espace de pilotage financier est prêt. Commencez par enregistrer une entreprise pour organiser ses exercices et ses données comptables."
        />
        <section data-scroll-reveal className="relative overflow-hidden rounded-xl bg-[#0b2041] p-7 text-white md:p-10">
          <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full border border-white/10" />
          <div className="pointer-events-none absolute -right-8 -top-12 h-48 w-48 rounded-full border border-white/10" />
          <div className="relative max-w-2xl">
            <p className="text-[10px] font-semibold uppercase tracking-[.22em] text-white/55">Première étape</p>
            <h2 className="mt-4 font-display text-2xl font-semibold tracking-tight md:text-3xl">
              Centralisez le suivi de votre entreprise.
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-7 text-white/70">
              Créez votre fiche entreprise, définissez son exercice comptable, puis importez vos balances mensuelles pour commencer l’analyse.
            </p>
            <Button asChild variant="brand" className="mt-7">
              <Link to="/entreprises">
                Créer mon entreprise <ArrowUpRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border bg-card p-5">
            <Building2 className="h-5 w-5 text-primary" />
            <h3 className="mt-4 font-semibold text-navy">Une entreprise, un espace dédié</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Retrouvez les informations et les périodes comptables dans un environnement organisé.
            </p>
          </div>
          <div className="rounded-xl border bg-card p-5">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <h3 className="mt-4 font-semibold text-navy">Des données maîtrisées</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Les données importées sont contrôlées avant validation et restent rattachées à leur période.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const sourceStatus = summary.latestFinancialImport?.status === "analyse"
    ? "Prévisualisation non validée"
    : summary.latestFinancialImport?.status === "valide"
      ? "Balance validée"
      : "Aucune période disponible";
  const prioritySignals = summary.signals.slice(0, 3);
  const reportDate = new Date().toLocaleDateString("fr-FR", { dateStyle: "long" });
  const revenuePoints = summary.evolution.filter((point) => point.revenue !== null);
  const firstRevenue = revenuePoints[0]?.revenue ?? null;
  const lastRevenue = revenuePoints[revenuePoints.length - 1]?.revenue ?? null;
  const revenueChange = firstRevenue !== null && firstRevenue !== 0 && lastRevenue !== null
    ? ((lastRevenue - firstRevenue) / Math.abs(firstRevenue)) * 100
    : null;
  const frngValue = summary.equilibriumBars.find((item) => item.name === "FRNG")?.value ?? null;
  const bfrValue = summary.equilibriumBars.find((item) => item.name === "BFR global")?.value ?? null;
  const cashValue = summary.equilibriumBars.find((item) => item.name === "Trésorerie nette")?.value ?? null;
  const ebitdaValue = summary.sigBars.find((item) => item.key === "V323")?.value ?? null;
  const netIncomeValue = summary.sigBars.find((item) => item.key === "V342")?.value ?? null;
  const generalLiquidity = summary.liquidityBars.find((item) => item.name === "Générale")?.value ?? null;
  const netCycle = summary.cycleBars.find((item) => item.kind === "net")?.days ?? null;
  const revenueInsight = revenuePoints.length >= 2
    ? revenueChange === null
      ? "La courbe retrace le chiffre d’affaires des périodes disponibles. Elle décrit le niveau d’activité, mais ne suffit pas à mesurer la rentabilité."
      : `Entre la première et la dernière période affichées, le chiffre d’affaires ${revenueChange >= 0 ? "progresse" : "recule"} de ${Math.abs(revenueChange).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %. Cette évolution mesure l’activité, pas à elle seule la rentabilité.`
    : "Deux périodes mensuelles exploitables au minimum sont nécessaires pour commenter une évolution.";
  const equilibriumInsight = frngValue !== null && bfrValue !== null && cashValue !== null
    ? `Le FRNG (${formatCompactCurrency(frngValue)}), le BFR (${formatCompactCurrency(bfrValue)}) et la trésorerie nette (${formatCompactCurrency(cashValue)}) se lisent ensemble : la trésorerie nette correspond au FRNG diminué du BFR. ${cashValue >= 0 ? "Le solde ressort positif sur la période." : "Le solde ressort négatif sur la période et mérite une attention particulière."}`
    : "La lecture complète nécessite les trois composantes : FRNG, BFR et trésorerie nette. Les postes absents ne sont pas estimés.";
  const performanceInsight = ebitdaValue !== null || netIncomeValue !== null
    ? `L’EBE mesure la performance de l’activité avant amortissements et éléments financiers ; le résultat net représente le solde final. ${ebitdaValue !== null ? (ebitdaValue >= 0 ? "L’EBE est positif." : "L’EBE est négatif.") : "L’EBE n’est pas calculable."} ${netIncomeValue !== null ? (netIncomeValue >= 0 ? "Le résultat net est positif." : "Le résultat net est négatif.") : "Le résultat net n’est pas calculable."}`
    : "Les soldes intermédiaires apparaîtront lorsque les postes SYSCOHADA nécessaires seront disponibles.";
  const liquidityInsight = generalLiquidity !== null
    ? `Le ratio de liquidité générale est de ${generalLiquidity.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} x. Une valeur supérieure ou égale à 1 indique que les actifs courants couvrent les dettes à court terme sur la base des postes retenus ; elle ne garantit pas à elle seule la disponibilité immédiate de trésorerie.`
    : "Le ratio de liquidité générale n’est pas calculable avec les données disponibles.";
  const cycleInsight = summary.cycleBars.length
    ? `Les délais affichés décrivent la durée d’immobilisation dans le cycle d’exploitation. ${netCycle !== null ? `Le cycle net ressort à ${netCycle.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} jours.` : "Le cycle net n’est pas calculable."} Une durée élevée peut immobiliser davantage de trésorerie.`
    : "Les délais de stocks, clients et fournisseurs nécessitent des données d’activité et de bilan suffisantes.";
  const executiveFindings = [
    {
      title: "Activité",
      detail: revenuePoints.length >= 2 && revenueChange !== null
        ? `Le chiffre d’affaires évolue de ${revenueChange >= 0 ? "+" : "−"}${Math.abs(revenueChange).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} % entre les deux périodes mensuelles exploitables retenues. Cette comparaison porte sur les périodes affichées, pas sur une croissance annuelle.`
        : revenuePoints.length === 1
          ? "Une seule période exploitable est disponible : le niveau d’activité est mesuré, mais aucune tendance ne peut être conclue."
          : "Le chiffre d’affaires ne peut pas être commenté avec les données disponibles.",
    },
    {
      title: "Rentabilité",
      detail: ebitdaValue !== null && netIncomeValue !== null
        ? `L’EBE ressort à ${formatCompactCurrency(ebitdaValue)} ${currencyLabel} et le résultat net à ${formatCompactCurrency(netIncomeValue)} ${currencyLabel}. ${ebitdaValue >= 0 ? "L’activité dégage un excédent brut positif." : "L’activité présente un EBE négatif, signal de vigilance sur l’exploitation."} ${netIncomeValue >= 0 ? "Le résultat final est bénéficiaire." : "Le résultat final est déficitaire."}`
        : "La rentabilité ne peut être appréciée complètement : l’EBE ou le résultat net est indisponible.",
    },
    {
      title: "Équilibre financier",
      detail: frngValue !== null && bfrValue !== null && cashValue !== null
        ? `Le FRNG de ${formatCompactCurrency(frngValue)} ${currencyLabel} couvre un BFR de ${formatCompactCurrency(bfrValue)} ${currencyLabel}, pour une trésorerie nette de ${formatCompactCurrency(cashValue)} ${currencyLabel}. ${cashValue >= 0 ? "L’équilibre ressort positif à la date observée." : "La trésorerie nette négative appelle un suivi rapproché du financement du cycle."}`
        : "L’équilibre financier ne peut être conclu sans les trois composantes FRNG, BFR et trésorerie nette.",
    },
    {
      title: "Liquidité",
      detail: generalLiquidity !== null
        ? `Le ratio de liquidité générale s’établit à ${generalLiquidity.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} x. ${generalLiquidity >= 1 ? "Les actifs courants couvrent comptablement les dettes à court terme." : "Les actifs courants ne couvrent pas intégralement les dettes à court terme."} Ce ratio ne remplace pas l’examen des échéances et de la trésorerie disponible.`
        : "La liquidité générale n’est pas calculable avec les postes disponibles.",
    },
  ];

  return (
    <>
      <style>{`\n        .fisfin-executive-report { display: none; }\n        @page { size: A4; margin: 12mm; }\n        @media print {\n          body { background: #fff !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }\n          body * { visibility: hidden !important; }\n          .fisfin-sidebar-rail, .fisfin-topbar, .print-hidden { display: none !important; }\n          .fisfin-executive-report, .fisfin-executive-report * { visibility: visible !important; }\n          .fisfin-executive-report { display: block !important; position: absolute; top: 0; left: 0; width: 100%; padding: 0; color: #10213d !important; background: #fff !important; }\n          .fisfin-executive-report section, .fisfin-executive-report article { break-inside: avoid; }
          .fisfin-executive-report h1, .fisfin-executive-report h2, .fisfin-executive-report h3 { break-after: avoid; }
          .fisfin-executive-report p, .fisfin-executive-report li { orphans: 3; widows: 3; }
          .fisfin-executive-report .recharts-wrapper { max-width: 100% !important; }
          .fisfin-executive-report { font-family: Arial, sans-serif; font-size: 10pt; }\n        }\n      `}</style>

      <div className="print-hidden mx-auto max-w-[1360px] space-y-5">
        <header className="flex flex-col gap-4 border-b border-border/70 pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <nav aria-label="Fil d’Ariane" className="mb-2 flex items-center gap-2 text-[11px] text-muted-foreground">
              <span>Accueil</span>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-navy">Tableau de bord</span>
            </nav>
            <h1 className="break-words font-display text-[1.75rem] font-bold leading-tight tracking-[-.045em] text-navy sm:text-[2rem]">
              Bonjour, {ws.activeCompany.name}
            </h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground sm:text-[13px]">
              <span>Vue d’ensemble</span>
              <span aria-hidden="true">•</span>
              <span className="capitalize">
                {summary.latestFinancialImport
                  ? new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(new Date(summary.latestFinancialImport.period_end))
                  : ws.activeFiscalYear
                    ? "Exercice " + ws.activeFiscalYear.label
                    : "Aucune période sélectionnée"}
              </span>
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="brand">
              <Link to="/imports"><Upload className="mr-2 h-4 w-4" /> Importer une balance</Link>
            </Button>
            {readySnapshot && (
              <Button type="button" variant="outline" onClick={() => window.print()}>
                <Printer className="mr-2 h-4 w-4" /> Exporter PDF
              </Button>
            )}
          </div>
        </header>

        <section className="relative overflow-hidden rounded-2xl bg-[#0b2041] px-6 py-7 text-white md:px-8">
          <div className="pointer-events-none absolute -right-12 -top-24 h-72 w-72 rounded-full border border-white/10" />
          <div className="relative flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-white/55">Situation financière</p>
              <h2 className="mt-2 break-words font-display text-2xl font-semibold md:text-3xl">{ws.activeCompany.name}</h2>
              <p className="mt-2 text-sm text-white/70">
                {ws.activeFiscalYear ? "Exercice " + ws.activeFiscalYear.label + " · " + formatDate(ws.activeFiscalYear.start_date) + " au " + formatDate(ws.activeFiscalYear.end_date) : "Aucun exercice comptable actif"}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/15 pt-4 text-xs text-white/75">
                <span>{summary.validatedCount} balance(s) validée(s)</span>
                <span>{summary.pendingCount} analyse(s) en attente</span>
                <span>{summary.latestFinancialImport ? "Dernière période : " + formatDate(summary.latestFinancialImport.period_end) : "Aucune période analysée"}</span>
              </div>
            </div>
            <Button asChild variant="nav" className="border-white/20 bg-white/10 text-white hover:bg-white/15">
              <Link to="/analyse-financiere">Comprendre les résultats <ArrowUpRight className="ml-1 h-4 w-4" /></Link>
            </Button>
          </div>
        </section>

        {ws.activeFiscalYear ? (
          <>
            {loading ? (
              <Panel><p className="text-sm text-muted-foreground">Lecture de vos données financières…</p></Panel>
            ) : loadError ? (
              <Panel><p className="text-sm text-destructive">{loadError}</p></Panel>
            ) : readySnapshot ? (
              <>
                <section className="space-y-3">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-semibold text-navy">Les 8 indicateurs essentiels</h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {sourceStatus} · Arrêté au {summary.latestFinancialImport ? formatDate(summary.latestFinancialImport.period_end) : "—"}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground">{currencyLabel}</span>
                  </div>
                  {summary.latestFinancialImport?.status === "analyse" && (
                    <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs leading-5 text-navy">
                      Ces chiffres sont une prévisualisation issue d’une balance analysée. Ils ne remplacent pas une balance validée.
                    </p>
                  )}
                  <div className="fisfin-kpi-grid grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {summary.highlights.map((metric) => {
                      const calculable = metric.value !== null && Number.isFinite(metric.value);
                      const hasVariation = metric.variation !== null && Number.isFinite(metric.variation);
                      return (
                        <article key={metric.key} className="min-w-0 rounded-xl border border-border/80 bg-card p-4 shadow-sm">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-muted-foreground">{metric.label}</p>
                            {hasVariation && (
                              <span className={"shrink-0 text-[11px] font-semibold tabular-nums " + (metric.variation! >= 0 ? "text-success" : "text-destructive")}>
                                {metric.variation! > 0 ? "+" : ""}{metric.variation!.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %
                              </span>
                            )}
                          </div>
                          <p className="mt-3 break-words font-display text-2xl font-bold tracking-tight text-navy tabular-nums">
                            {calculable ? formatDashboardMetric(metric.value, metric.unit, currencyLabel) : "Non disponible"}
                          </p>
                          <p className="mt-2 text-xs leading-5 text-muted-foreground">{metric.explanation}</p>
                          <p className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{financialStatusLabel(metric.status)}</p>
                        </article>
                      );
                    })}
                  </div>
                </section>

                <div className="grid gap-5 xl:grid-cols-2">
                  <Panel title="Évolution du chiffre d’affaires" icon={<LineChartIcon className="h-5 w-5 text-primary" />}>
                    {summary.evolution.filter((point) => point.revenue !== null).length >= 2 ? (
                      <div className="h-64 w-full min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={summary.evolution} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                            <defs>
                              <linearGradient id="fisfinRevenueFillExecutive" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#123fc4" stopOpacity={0.22} />
                                <stop offset="95%" stopColor="#123fc4" stopOpacity={0} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                            <XAxis dataKey="label" tick={{ fill: "#52647f", fontSize: 11 }} axisLine={false} tickLine={false} />
                            <YAxis tickFormatter={formatCompactCurrency} tick={{ fill: "#657796", fontSize: 10 }} axisLine={false} tickLine={false} width={58} />
                            <Tooltip formatter={(value: number) => [formatDashboardMetric(value, "FCFA", currencyLabel), "Chiffre d’affaires"]} />
                            <Area type="monotone" dataKey="revenue" stroke="#123fc4" strokeWidth={2.5} fill="url(#fisfinRevenueFillExecutive)" connectNulls={false} />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="flex h-64 items-center justify-center rounded-lg border border-dashed bg-muted/20 px-5 text-center">
                        <p className="max-w-sm text-sm text-muted-foreground">L’évolution apparaîtra après l’enregistrement d’au moins deux périodes mensuelles exploitables.</p>
                      </div>
                    )}
                    <p className="mt-3 border-t pt-3 text-xs leading-5 text-muted-foreground">{revenueInsight}</p>
                  </Panel>

                  <Panel title="Équilibre financier" icon={<Landmark className="h-5 w-5 text-primary" />}>
                    {summary.equilibriumBars.length > 0 ? (
                      <div className="h-64 w-full min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={summary.equilibriumBars} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                            <XAxis dataKey="name" tick={{ fill: "#52647f", fontSize: 11 }} axisLine={false} tickLine={false} />
                            <YAxis tickFormatter={formatCompactCurrency} tick={{ fill: "#657796", fontSize: 10 }} axisLine={false} tickLine={false} width={58} />
                            <ReferenceLine y={0} stroke="#94a3b8" />
                            <Tooltip formatter={(value: number) => [formatDashboardMetric(value, "FCFA", currencyLabel), "Montant"]} />
                            <Bar dataKey="value" radius={[5, 5, 0, 0]}>
                              {summary.equilibriumBars.map((item) => (
                                <Cell key={item.name} fill={item.name === "Trésorerie nette" ? (item.value >= 0 ? "#16a765" : "#d64545") : item.name === "FRNG" ? "#123fc4" : "#d97706"} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="flex h-64 items-center justify-center rounded-lg border border-dashed bg-muted/20 px-5 text-center">
                        <p className="max-w-sm text-sm text-muted-foreground">L’équilibre financier sera affiché lorsque le FRNG, le BFR et la trésorerie nette seront calculables.</p>
                      </div>
                    )}
                    <p className="mt-3 border-t pt-3 text-xs leading-5 text-muted-foreground">{equilibriumInsight}</p>
                  </Panel>
                </div>

                <section className="grid gap-5 xl:grid-cols-3">
                  <Panel title="Performance économique" icon={<BarChart3 className="h-5 w-5 text-primary" />}>
                    {summary.sigBars.length ? (
                      <div className="h-56 w-full min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={summary.sigBars} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                            <XAxis dataKey="name" tick={{ fill: "#52647f", fontSize: 10 }} axisLine={false} tickLine={false} />
                            <YAxis tickFormatter={formatCompactCurrency} tick={{ fill: "#657796", fontSize: 9 }} axisLine={false} tickLine={false} width={48} />
                            <ReferenceLine y={0} stroke="#94a3b8" />
                            <Tooltip formatter={(value: number) => [formatDashboardMetric(value, "FCFA", currencyLabel), "Montant"]} />
                            <Bar dataKey="value" fill="#123fc4" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : <p className="flex h-56 items-center justify-center text-sm text-muted-foreground">Soldes économiques indisponibles.</p>}
                    <p className="mt-3 border-t pt-3 text-xs leading-5 text-muted-foreground">{performanceInsight}</p>
                  </Panel>

                  <Panel title="Liquidité" icon={<ShieldCheck className="h-5 w-5 text-primary" />}>
                    {summary.liquidityBars.length ? (
                      <div className="h-56 w-full min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={summary.liquidityBars} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                            <XAxis dataKey="name" tick={{ fill: "#52647f", fontSize: 10 }} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fill: "#657796", fontSize: 9 }} axisLine={false} tickLine={false} width={34} />
                            <ReferenceLine y={1} stroke="#d97706" strokeDasharray="4 4" />
                            <Tooltip formatter={(value: number) => [`${value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} x`, "Ratio"]} />
                            <Bar dataKey="value" fill="#168b70" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : <p className="flex h-56 items-center justify-center text-sm text-muted-foreground">Ratios de liquidité indisponibles.</p>}
                    <p className="mt-3 border-t pt-3 text-xs leading-5 text-muted-foreground">{liquidityInsight}</p>
                  </Panel>

                  <Panel title="Cycle d’exploitation" icon={<CalendarRange className="h-5 w-5 text-primary" />}>
                    {summary.cycleBars.length ? (
                      <div className="h-56 w-full min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={summary.cycleBars} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                            <XAxis dataKey="name" tick={{ fill: "#52647f", fontSize: 10 }} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fill: "#657796", fontSize: 9 }} axisLine={false} tickLine={false} width={34} />
                            <ReferenceLine y={0} stroke="#94a3b8" />
                            <Tooltip formatter={(value: number) => [`${value.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} jours`, "Délai"]} />
                            <Bar dataKey="days" fill="#d18a24" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : <p className="flex h-56 items-center justify-center text-sm text-muted-foreground">Délais du cycle indisponibles.</p>}
                    <p className="mt-3 border-t pt-3 text-xs leading-5 text-muted-foreground">{cycleInsight}</p>
                  </Panel>
                </section>

                <section className="rounded-xl border bg-card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-semibold text-navy">Points d’attention</h2>
                      <p className="mt-1 text-xs text-muted-foreground">Les signaux prioritaires issus des règles financières disponibles.</p>
                    </div>
                    <Link to="/analyse-financiere" className="text-xs font-semibold text-primary hover:underline">Voir les explications</Link>
                  </div>
                  {prioritySignals.length ? (
                    <div className="mt-4 space-y-3">
                      {prioritySignals.map((item) => (
                        <div key={item.kind + "-" + item.id} className="flex gap-3 border-t border-border/70 pt-3 first:border-0 first:pt-0">
                          <AlertTriangle className={"mt-0.5 h-4 w-4 shrink-0 " + (item.severity === "critique" ? "text-destructive" : "text-warning")} />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-navy">{item.name}</p>
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.message}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
                      <CheckCircle2 className="h-4 w-4 text-success" />
                      Aucun signal prioritaire détecté par les règles disponibles sur cette période.
                    </div>
                  )}
                </section>
              </>
            ) : (
              <Panel title="Votre tableau de bord est prêt à être alimenté">
                <p className="text-sm leading-6 text-muted-foreground">
                  {summary.latestFinancialImport
                    ? "La dernière balance ne permet pas encore de produire une synthèse exploitable. Consultez les quelques points à corriger dans l’analyse financière."
                    : "Importez une balance mensuelle puis lancez son analyse. Les indicateurs calculables apparaîtront ici, sans estimation des données absentes."}
                </p>
                <Button asChild variant="brand" className="mt-4"><Link to={summary.latestFinancialImport ? "/analyse-financiere" : "/imports"}>{summary.latestFinancialImport ? "Consulter l’analyse" : "Importer une balance"}</Link></Button>
              </Panel>
            )}
          </>
        ) : (
          <Panel title="Commencez votre suivi financier">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-2xl text-sm leading-6 text-muted-foreground">Créez un exercice comptable puis importez vos balances mensuelles pour construire votre historique financier.</p>
              <Button asChild variant="brand"><Link to="/exercices"><CalendarRange className="mr-2 h-4 w-4" />Créer un exercice</Link></Button>
            </div>
          </Panel>
        )}
      </div>

      <main className="fisfin-executive-report">
        <header className="border-b-2 border-[#123fc4] pb-5">
          <p className="text-xs font-bold uppercase tracking-[.24em] text-[#123fc4]">FISFIN · Rapport de pilotage financier</p>
          <h1 className="mt-3 text-3xl font-bold text-[#10213d]">{ws.activeCompany.name}</h1>
          <p className="mt-2 text-sm text-[#52647f]">
            {ws.activeFiscalYear ? "Exercice " + ws.activeFiscalYear.label : "Exercice non défini"}
            {summary.latestFinancialImport ? " · Situation arrêtée au " + formatDate(summary.latestFinancialImport.period_end) : ""}
          </p>
          <p className="mt-2 text-xs text-[#657796]">Document généré le {reportDate} · Devise : {currencyLabel}</p>
          <p className="mt-2 text-xs font-semibold text-[#52647f]">Source : {summary.latestFinancialImport?.file_name ?? "Aucune balance disponible"} · {sourceStatus}</p>
        </header>

        {readySnapshot ? (
          <>
            <section className="mt-6">
              <h2 className="text-lg font-bold text-[#10213d]">Synthèse exécutive</h2>
              <p className="mt-2 text-sm leading-6 text-[#52647f]">
                Ce rapport présente les indicateurs calculés à partir de la dernière balance mensuelle exploitable. Les données absentes ne sont pas estimées. Les prévisualisations non validées sont identifiées comme telles.
              </p>
              {summary.latestFinancialImport?.status === "analyse" && (
                <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900">
                  Attention : cette synthèse est une prévisualisation non validée et ne constitue pas un arrêté comptable officiel.
                </p>
              )}
            </section>
            <section className="mt-6">
              <h2 className="text-lg font-bold text-[#10213d]">Lecture du dirigeant</h2>
              <p className="mt-1 text-xs leading-5 text-[#657796]">Les constats ci-dessous sont générés à partir des indicateurs calculés pour la période source.</p>
              <div className="mt-3 grid grid-cols-2 gap-3">
                {executiveFindings.map((finding) => (
                  <article key={finding.title} className="rounded-lg border border-[#dce4ef] border-l-4 border-l-[#123fc4] p-3">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-[#123fc4]">{finding.title}</h3>
                    <p className="mt-2 text-xs leading-5 text-[#52647f]">{finding.detail}</p>
                  </article>
                ))}
              </div>
            </section>
            <section className="mt-6">
              <h2 className="text-lg font-bold text-[#10213d]">Indicateurs essentiels</h2>
              <div className="mt-3 grid grid-cols-2 gap-3">
                {summary.highlights.map((metric) => (
                  <article key={metric.key} className="rounded-lg border border-[#dce4ef] p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#657796]">{metric.label}</p>
                    <p className="mt-2 text-xl font-bold text-[#10213d] tabular-nums">
                      {metric.value !== null && Number.isFinite(metric.value) ? formatDashboardMetric(metric.value, metric.unit, currencyLabel) : "Non disponible"}
                    </p>
                    <p className="mt-1 text-[10px] text-[#657796]">{financialStatusLabel(metric.status)}</p>
                  </article>
                ))}
              </div>
            </section>
            <section className="mt-6 grid grid-cols-2 gap-4">
              <div className="rounded-lg border border-[#dce4ef] p-3">
                <h2 className="text-sm font-bold text-[#10213d]">Évolution du chiffre d’affaires</h2>
                {summary.evolution.filter((point) => point.revenue !== null).length >= 2 ? (
                  <div className="mt-2 h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={summary.evolution} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                        <YAxis tickFormatter={formatCompactCurrency} tick={{ fontSize: 8 }} width={45} />
                        <Tooltip formatter={(value: number) => [formatDashboardMetric(value, "FCFA", currencyLabel), "CA"]} />
                        <Area type="monotone" dataKey="revenue" stroke="#123fc4" fill="#dbe7ff" connectNulls={false} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                ) : <p className="mt-3 text-xs text-[#657796]">Historique insuffisant pour afficher une évolution.</p>}
                <p className="mt-2 border-t pt-2 text-[10px] leading-4 text-[#52647f]">{revenueInsight}</p>
              </div>
              <div className="rounded-lg border border-[#dce4ef] p-3">
                <h2 className="text-sm font-bold text-[#10213d]">Équilibre financier</h2>
                {summary.equilibriumBars.length ? (
                  <div className="mt-2 h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={summary.equilibriumBars} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 9 }} />
                        <YAxis tickFormatter={formatCompactCurrency} tick={{ fontSize: 8 }} width={45} />
                        <ReferenceLine y={0} stroke="#94a3b8" />
                        <Tooltip formatter={(value: number) => [formatDashboardMetric(value, "FCFA", currencyLabel), "Montant"]} />
                        <Bar dataKey="value" fill="#123fc4" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : <p className="mt-3 text-xs text-[#657796]">Données insuffisantes pour afficher cet équilibre.</p>}
                <p className="mt-2 border-t pt-2 text-[10px] leading-4 text-[#52647f]">{equilibriumInsight}</p>
              </div>
            </section>
            <section className="mt-6 grid grid-cols-2 gap-4">
              <article className="rounded-lg border border-[#dce4ef] p-3">
                <h2 className="text-sm font-bold text-[#10213d]">Performance économique</h2>
                {summary.sigBars.length ? (
                  <div className="mt-2 h-40">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={summary.sigBars} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 8 }} />
                        <YAxis tickFormatter={formatCompactCurrency} tick={{ fontSize: 7 }} width={38} />
                        <ReferenceLine y={0} stroke="#94a3b8" />
                        <Bar dataKey="value" fill="#123fc4" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : <p className="mt-2 text-xs text-[#657796]">Données indisponibles.</p>}
                <p className="mt-2 text-[10px] leading-4 text-[#52647f]">{performanceInsight}</p>
              </article>
              <article className="rounded-lg border border-[#dce4ef] p-3">
                <h2 className="text-sm font-bold text-[#10213d]">Liquidité</h2>
                {summary.liquidityBars.length ? (
                  <div className="mt-2 h-40">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={summary.liquidityBars} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 8 }} />
                        <YAxis tick={{ fontSize: 7 }} width={30} />
                        <ReferenceLine y={1} stroke="#d97706" strokeDasharray="4 4" />
                        <Bar dataKey="value" fill="#168b70" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : <p className="mt-2 text-xs text-[#657796]">Données indisponibles.</p>}
                <p className="mt-2 text-[10px] leading-4 text-[#52647f]">{liquidityInsight}</p>
              </article>
              <article className="rounded-lg border border-[#dce4ef] p-3">
                <h2 className="text-sm font-bold text-[#10213d]">Cycle d’exploitation</h2>
                {summary.cycleBars.length ? (
                  <div className="mt-2 h-40">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={summary.cycleBars} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 8 }} />
                        <YAxis tick={{ fontSize: 7 }} width={30} />
                        <ReferenceLine y={0} stroke="#94a3b8" />
                        <Bar dataKey="days" fill="#d18a24" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : <p className="mt-2 text-xs text-[#657796]">Données indisponibles.</p>}
                <p className="mt-2 text-[10px] leading-4 text-[#52647f]">{cycleInsight}</p>
              </article>
            </section>
            <section className="mt-6 rounded-lg border border-[#dce4ef] p-4">
              <h2 className="text-lg font-bold text-[#10213d]">Fiabilité et limites de l’analyse</h2>
              <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-[#657796]">Statut de la source</p>
                  <p className="mt-1 font-semibold text-[#10213d]">{sourceStatus}</p>
                </div>
                <div>
                  <p className="text-[#657796]">Indicateurs calculables</p>
                  <p className="mt-1 font-semibold text-[#10213d]">{summary.indicatorCoverage.calculable} / {summary.indicatorCoverage.total}</p>
                </div>
                <div>
                  <p className="text-[#657796]">Contrôles conformes</p>
                  <p className="mt-1 font-semibold text-[#10213d]">{summary.controlsSummary.ok}</p>
                </div>
                <div>
                  <p className="text-[#657796]">Écarts détectés</p>
                  <p className="mt-1 font-semibold text-[#10213d]">{summary.controlsSummary.ecart}</p>
                </div>
              </div>
              <p className="mt-3 border-t border-[#dce4ef] pt-3 text-xs leading-5 text-[#52647f]">{summary.comparisonSummary}</p>
              {readySnapshot.issues.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-[#52647f]">
                  {readySnapshot.issues.map((issue, index) => <li key={index}>{issue}</li>)}
                </ul>
              )}
              {summary.controlsSummary.nonCalculable > 0 && (
                <p className="mt-2 text-xs leading-5 text-[#657796]">{summary.controlsSummary.nonCalculable} contrôle(s) non calculable(s) ou non applicable(s) ne permettent pas de conclure sur ces postes.</p>
              )}
            </section>
            <section className="mt-6">
              <h2 className="text-lg font-bold text-[#10213d]">Points d’attention et actions proposées</h2>
              {prioritySignals.length ? (
                <ul className="mt-3 space-y-3">
                  {prioritySignals.map((item) => (
                    <li key={item.kind + "-" + item.id} className="break-inside-avoid border-l-2 border-[#d97706] pl-3">
                      <p className="text-sm font-semibold text-[#10213d]">{item.name}</p>
                      <p className="mt-1 text-xs leading-5 text-[#52647f]">{item.message}</p>
                      {item.recommendation && <p className="mt-1 text-xs leading-5 text-[#123fc4]"><strong>Action proposée :</strong> {item.recommendation}</p>}
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-3 text-sm text-[#52647f]">Aucun signal prioritaire détecté par les règles disponibles sur cette période. Cela ne dispense pas des contrôles comptables habituels.</p>}
            </section>
          </>
        ) : (
          <p className="mt-6 rounded-lg border border-[#dce4ef] p-4 text-sm text-[#52647f]">Aucune synthèse financière exploitable n’est disponible pour cette période. Importez et analysez une balance pour générer le rapport.</p>
        )}
        <footer className="mt-8 border-t border-[#dce4ef] pt-3 text-[10px] text-[#657796]">
          FISFIN · Document confidentiel de pilotage · Source et statut indiqués ci-dessus · Les valeurs non calculables restent non renseignées.
        </footer>
      </main>
    </>
  );
}
