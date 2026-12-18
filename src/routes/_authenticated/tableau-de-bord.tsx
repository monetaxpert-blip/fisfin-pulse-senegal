import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Building2, CalendarRange, History, Landmark, LineChart, Upload, ArrowUpRight, ShieldCheck, Activity } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { supabase } from "@/integrations/supabase/client";
import { FINANCIAL_ENGINE_VERSION, type FinancialIndicatorSet } from "@/lib/accounting/financial-engine";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { ActivityList } from "@/components/ActivityList";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({ meta: [{ title: "Tableau de bord | FISFIN" }, { name: "description", content: "Vue d'ensemble financière de votre entreprise." }, { property: "og:title", content: "Tableau de bord | FISFIN" }, { property: "og:description", content: "Vue d'ensemble financière." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Dashboard,
});

interface DashboardSnapshot {
  engineVersion: string;
  indicators: FinancialIndicatorSet;
  ready: boolean;
  issues: string[];
}

interface DashboardImport {
  summary: unknown;
  period_end: string;
}

const dashboardMetrics: Array<{ id: keyof FinancialIndicatorSet; label: string; description: string }> = [
  { id: "IND008", label: "Taux de marge nette", description: "Résultat net / chiffre d'affaires" },
  { id: "IND013", label: "Fonds de roulement net global", description: "Ressources stables − emplois stables" },
  { id: "IND016", label: "Besoin en fonds de roulement global", description: "Besoin en fonds de roulement d'exploitation + besoin en fonds de roulement hors activités ordinaires" },
  { id: "IND017", label: "Trésorerie nette", description: "Trésorerie-actif − trésorerie-passif" },
];

function financialStatusLabel(status: string | undefined): string {
  const labels: Record<string, string> = {
    calcule: "Calculé",
    a_verifier: "À vérifier",
    non_calculable: "Non calculable",
    non_applicable: "Non applicable",
    non_pertinent: "Non pertinent",
  };
  return status ? labels[status] ?? status.replaceAll("_", " ") : "Indisponible";
}

function formatMetric(value: number | null, unit: string): string {
  if (value === null || !Number.isFinite(value)) return "Non calculable";
  const formatted = value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  if (unit === "FCFA") return formatted + " FCFA";
  if (unit === "%") return formatted + " %";
  if (unit === "x") return formatted + " x";
  if (unit === "jours") return formatted + " jours";
  if (unit === "années") return formatted + " ans";
  return formatted;
}

function Dashboard() {
  const ws = useWorkspace();
  const first = (ws.profile?.full_name || "").split(" ")[0];
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [snapshotPeriodEnd, setSnapshotPeriodEnd] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadSnapshot() {
      const companyId = ws.activeCompany?.id;
      const fiscalYearId = ws.activeFiscalYear?.id;
      if (!companyId || !fiscalYearId) {
        setSnapshot(null);
        setSnapshotPeriodEnd(null);
        setSnapshotError(null);
        setSnapshotLoading(false);
        return;
      }
      setSnapshotLoading(true);
      setSnapshotError(null);
      const { data, error } = await supabase
        .from("balance_imports")
        .select("summary, period_end")
        .eq("company_id", companyId)
        .eq("fiscal_year_id", fiscalYearId)
        .eq("status", "valide")
        .eq("is_reference", true)
        .order("period_end", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!active) return;
      if (error) {
        setSnapshot(null);
        setSnapshotError("La synthèse financière n’a pas pu être chargée.");
        setSnapshotLoading(false);
        return;
      }
      const summary = data?.summary && typeof data.summary === "object"
        ? data.summary as Record<string, unknown>
        : null;
      const candidate = summary?.["financialSnapshot"] && typeof summary["financialSnapshot"] === "object"
        ? summary["financialSnapshot"] as DashboardSnapshot
        : null;
      if (candidate?.engineVersion === FINANCIAL_ENGINE_VERSION && candidate.indicators && candidate.ready) {
        setSnapshot(candidate);
        setSnapshotPeriodEnd((data as DashboardImport | null)?.period_end ?? null);
      } else {
        setSnapshot(null);
        setSnapshotPeriodEnd((data as DashboardImport | null)?.period_end ?? null);
      }
      setSnapshotLoading(false);
    }
    void loadSnapshot();
    return () => { active = false; };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id]);

  if (ws.loading) return <div className="mx-auto max-w-6xl py-16"><div className="h-2 w-20 animate-pulse rounded bg-primary/20" /><p className="mt-4 text-sm text-muted-foreground">Préparation de votre espace financier…</p></div>;

  if (!ws.activeCompany) return (
    <div className="mx-auto max-w-5xl">
      <PageHeader eyebrow="FISFIN / CONFIGURATION" title={`Bienvenue${first ? `, ${first}` : ""}.`} subtitle="Votre espace de pilotage financier est prêt. Commencez par enregistrer une entreprise pour organiser ses exercices et ses données comptables." />
      <section data-scroll-reveal className="relative overflow-hidden rounded-xl bg-[#0b2041] p-7 text-white md:p-10">
        <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-8 -top-12 h-48 w-48 rounded-full border border-white/10" />
        <div className="relative max-w-2xl">
          <p className="text-[10px] font-semibold uppercase tracking-[.22em] text-white/55">Première étape</p>
          <h2 className="mt-4 font-display text-2xl font-semibold tracking-tight md:text-3xl">Centralisez le suivi de votre entreprise.</h2>
          <p className="mt-3 max-w-xl text-sm leading-7 text-white/70">Créez votre fiche entreprise, définissez son exercice comptable, puis importez vos balances mensuelles pour commencer l’analyse.</p>
          <Button asChild variant="brand" className="mt-7"><Link to="/entreprises">Créer mon entreprise <ArrowUpRight className="ml-1 h-4 w-4" /></Link></Button>
        </div>
      </section>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border bg-card p-5"><Building2 className="h-5 w-5 text-primary" /><h3 className="mt-4 font-semibold text-navy">Une entreprise, un espace dédié</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">Retrouvez les informations et les périodes comptables dans un environnement organisé.</p></div>
        <div className="rounded-xl border bg-card p-5"><ShieldCheck className="h-5 w-5 text-primary" /><h3 className="mt-4 font-semibold text-navy">Des données maîtrisées</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">Les données importées sont contrôlées avant validation et restent rattachées à leur période.</p></div>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        eyebrow="FISFIN / PILOTAGE"
        title="Tableau de bord"
        subtitle={`Bonjour${first ? `, ${first}` : ""}. Retrouvez les opérations et les analyses de ${ws.activeCompany.name}${ws.activeFiscalYear ? ` · Exercice ${ws.activeFiscalYear.label}` : ""}.`}
        actions={<Button asChild variant="brand"><Link to="/imports"><Upload className="mr-2 h-4 w-4" />Importer une balance</Link></Button>}
      />

      <section className="fisfin-dashboard-hero relative overflow-hidden rounded-2xl bg-[#0b2041] px-6 py-7 text-white md:px-8 md:py-8">
        <div className="pointer-events-none absolute right-0 top-0 h-full w-[42%] opacity-30" style={{ backgroundImage: "linear-gradient(135deg, transparent 45%, rgba(255,255,255,.12) 45.2%, transparent 45.6%), linear-gradient(45deg, transparent 60%, rgba(255,255,255,.1) 60.2%, transparent 60.6%)" }} />
        <div className="relative flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[.22em] text-white/55">Entreprise sélectionnée</p>
            <h2 className="mt-3 break-words font-display text-2xl font-semibold tracking-tight md:text-[2rem]">{ws.activeCompany.name}</h2>
            <p className="mt-2 text-sm text-white/65">{ws.activeFiscalYear ? `Exercice ${ws.activeFiscalYear.label} · Du ${formatDate(ws.activeFiscalYear.start_date)} au ${formatDate(ws.activeFiscalYear.end_date)}` : "Aucun exercice comptable actif"}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="nav" className="border-white/20 bg-white/10 text-white hover:bg-white/15"><Link to="/entreprises">Gérer l’entreprise <ArrowUpRight className="ml-1 h-4 w-4" /></Link></Button>
            {ws.activeFiscalYear ? <Button asChild variant="brand"><Link to="/imports"><Upload className="mr-2 h-4 w-4" />Nouvel import</Link></Button> : <Button asChild variant="brand"><Link to="/exercices"><CalendarRange className="mr-2 h-4 w-4" />Créer un exercice</Link></Button>}
          </div>
        </div>
      </section>

      {ws.activeFiscalYear && (
        <Panel title="Synthèse financière" icon={<Activity className="h-[18px] w-[18px]" />}>
          {snapshotLoading ? (
            <p className="text-sm text-muted-foreground" aria-live="polite">Lecture de la dernière balance validée…</p>
          ) : snapshotError ? (
            <p className="text-sm text-destructive" role="status">{snapshotError}</p>
          ) : snapshot ? (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">Dernière période de référence{snapshotPeriodEnd ? ` · arrêtée au ${formatDate(snapshotPeriodEnd)}` : ""}</p>
                <Link to="/analyse-financiere" className="text-sm font-semibold text-primary hover:underline">Voir l’analyse complète</Link>
              </div>
              <div className="fisfin-kpi-grid grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {dashboardMetrics.map((metric) => {
                  const item = snapshot.indicators[metric.id];
                  const numericValue = typeof item?.value === "number" && Number.isFinite(item.value) ? item.value : null;
                  const calculable = numericValue !== null;
                  return (
                    <article key={metric.id} className="fisfin-metric-card min-w-0 rounded-xl border border-border/80 bg-background/70 p-4">
                      <p className="fisfin-metric-label text-xs font-semibold text-muted-foreground">{metric.label}</p>
                      <p className="fisfin-metric-value mt-3 break-words font-display text-xl font-bold tracking-tight text-navy tabular-nums">{calculable ? formatMetric(numericValue, item.unit) : "Non calculable"}</p>
                      <p className="fisfin-metric-explanation mt-2 text-xs leading-5 text-muted-foreground">{calculable ? metric.description : item?.explanation ?? "Les données nécessaires ne sont pas disponibles pour cette période."}</p>
                      <span className={`fisfin-metric-status mt-3 inline-flex rounded-md px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${item?.status === "calcule" ? "bg-success/10 text-success" : item?.status === "a_verifier" ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground"}`}>{financialStatusLabel(item?.status)}</span>
                    </article>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-navy">{snapshotPeriodEnd ? "Synthèse à actualiser" : "Aucune balance validée pour cet exercice"}</p>
                <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">{snapshotPeriodEnd ? "La dernière période enregistrée ne contient pas de synthèse exploitable avec la version actuelle du moteur. Consultez l’analyse pour connaître les contrôles à effectuer." : "Importez une balance, vérifiez les contrôles puis validez la période. Les indicateurs apparaîtront ici uniquement lorsqu’ils seront calculables."}</p>
              </div>
              <Button asChild variant="outline"><Link to={snapshotPeriodEnd ? "/analyse-financiere" : "/imports"}>{snapshotPeriodEnd ? "Consulter l’analyse" : "Importer une balance"}</Link></Button>
            </div>
          )}
        </Panel>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,.85fr)]">
        <Panel title="Suivi des données comptables" icon={<Upload className="h-[18px] w-[18px]" />}>
          {ws.activeFiscalYear ? (
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-xl">
                <p className="text-sm font-semibold text-navy">Alimentez votre suivi financier</p>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">Importez la balance du mois. FISFIN vérifie les données, contrôle les équilibres et prépare les indicateurs à partir des informations validées.</p>
                <p className="mt-3 text-xs text-muted-foreground">Période de référence : {ws.activeFiscalYear.label}</p>
              </div>
              <Button asChild variant="brand" className="shrink-0"><Link to="/imports">Accéder aux imports <ArrowUpRight className="ml-1 h-4 w-4" /></Link></Button>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm leading-6 text-muted-foreground">Définissez un exercice comptable pour cette entreprise avant d’enregistrer une balance mensuelle.</p>
              <Button asChild variant="brand"><Link to="/exercices"><CalendarRange className="mr-2 h-4 w-4" />Créer un exercice</Link></Button>
            </div>
          )}
        </Panel>
        <Panel title="Activité récente" icon={<History className="h-[18px] w-[18px]" />}>
          <ActivityList companyId={ws.activeCompany.id} limit={6} />
        </Panel>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Link data-scroll-reveal to="/analyse-financiere" className="group flex min-w-0 items-start gap-4 rounded-xl border border-border/80 bg-card p-5 transition-colors hover:border-primary/35">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-primary"><LineChart className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1"><span className="block font-semibold text-navy">Analyse financière</span><span className="mt-1 block text-sm leading-6 text-muted-foreground">Consultez les indicateurs de rentabilité, liquidité, solvabilité, fonds de roulement net global, besoin en fonds de roulement et trésorerie calculés à partir des balances validées.</span></span>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </Link>
        <Link to="/analyse-financiere" className="group flex min-w-0 items-start gap-4 rounded-xl border border-border/80 bg-card p-5 transition-colors hover:border-primary/35">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-primary"><Landmark className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1"><span className="block font-semibold text-navy">Diagnostics et alertes</span><span className="mt-1 block text-sm leading-6 text-muted-foreground">Retrouvez les contrôles de cohérence, les alertes disponibles et les limites liées aux données manquantes.</span></span>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </Link>
      </div>
    </div>
  );
}
