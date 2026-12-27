import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, BriefcaseBusiness, ChartNoAxesColumnIncreasing,
  CircleAlert, CircleCheck, Droplets, FileText, Folder, Landmark, Layers3, LogOut,
  Menu, Percent, Search, Settings, ShieldCheck, Wallet,
} from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { supabase } from "@/integrations/supabase/client";
import { buildDashboardSummary, type DashboardImportRow, type StoredDashboardSnapshot } from "@/lib/accounting/dashboard-metrics";
import { recalculateFinancialImport } from "@/lib/accounting/financial-import-recalculation";
import { consolidateMonthlyFinancialSources } from "@/lib/accounting/monthly-consolidation";
import { calculateFinancialIndicators, FINANCIAL_ENGINE_VERSION, type FinancialPeriod } from "@/lib/accounting/financial-engine";
import { evaluateFinancialAlerts, evaluateFinancialDiagnostics } from "@/lib/accounting/financial-insights";
import { evaluateFinancialControls } from "@/lib/accounting/financial-controls";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Logo } from "@/components/brand/Logo";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({ meta: [
    { title: "Tableau de bord | FISFIN" },
    { name: "description", content: "Tableau de bord financier de votre entreprise." },
  ] }),
  component: Dashboard,
});

function n(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function fmt(value: number | null, decimals = 0): string {
  return value === null ? "Non disponible" : value.toLocaleString("fr-FR", { maximumFractionDigits: decimals, minimumFractionDigits: decimals });
}
function money(value: number | null): string {
  return value === null ? "Non disponible" : `${fmt(value)} FCFA`;
}
function shortMonth(value?: string | null): string {
  if (!value) return "Période non définie";
  return new Date(value + "T00:00:00Z").toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
}
function dateLabel(value?: string | null): string {
  if (!value) return "Non disponible";
  return new Date(value + "T00:00:00Z").toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
}
function change(now: number | null, before: number | null): number | null {
  return now === null || before === null || before === 0 ? null : (now - before) / Math.abs(before) * 100;
}
function Sparkline({ values, positive = true }: { values: Array<number | null>; positive?: boolean }) {
  const usable = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (usable.length < 2) return <span className="block h-7 w-[54px]" />;
  const min = Math.min(...usable), max = Math.max(...usable), range = max - min || 1;
  const points = values.map((v, i) => v === null ? null : `${(i / Math.max(1, values.length - 1)) * 100},${25 - ((v - min) / range) * 21}`).filter(Boolean).join(" ");
  return <svg viewBox="0 0 100 30" className="h-7 w-[58px] shrink-0 overflow-visible" aria-hidden="true">
    <polyline className="sparkline-polyline" points={points} fill="none" stroke={positive ? "#174B9B" : "#A8B6C9"} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
function Trend({ value, inverse = false }: { value: number | null; inverse?: boolean }) {
  if (value === null) return <span className="rounded-md bg-[#F1F4F8] px-2 py-1 text-[11px] text-[#7C8798]">Comparaison indisponible</span>;
  const up = value >= 0;
  const good = inverse ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return <span className={`inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-semibold ${good ? "bg-[#E5F5EF] text-[#27956E]" : "bg-[#FCEBEC] text-[#C6535B]"}`}>
    <Icon className="h-3 w-3" />{fmt(Math.abs(value), 1)} %
  </span>;
}
function NavLink({ to, label, icon: Icon, active = false, onClick }: {
  to: "/tableau-de-bord" | "/analyse-financiere" | "/imports" | "/rapports" | "/profil";
  label: string; icon: typeof Activity; active?: boolean; onClick?: () => void;
}) {
  return <Link to={to} onClick={onClick} className={`flex h-[36px] items-center gap-3 rounded-[9px] px-3 text-[12px] transition-colors ${active ? "bg-white text-[#102B5A] font-bold shadow-sm" : "text-[#B9C7E0] hover:bg-white/10 hover:text-white"}`}>
    <Icon className={`h-[17px] w-[17px] shrink-0 ${active ? "text-[#174B9B]" : "text-[#A9B9D4]"}`} strokeWidth={1.8} />
    <span>{label}</span>
  </Link>;
}


function AnimatedDashboardValue({ value, formatValue }: { value: number | null; formatValue: (value: number) => string }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (value === null || !Number.isFinite(value)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setDisplay(value); return; }
    let frame = 0;
    const start = performance.now();
    const duration = 900;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      setDisplay(value * (1 - Math.pow(1 - progress, 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{value === null ? "Non disponible" : formatValue(display)}</>;
}

type DashboardRecalculationRow = DashboardImportRow & { column_mapping?: Record<string, unknown> | null; excluded_rows?: unknown };

function Dashboard() {
  const ws = useWorkspace();
  const [imports, setImports] = useState<DashboardRecalculationRow[]>([]);
  const [recalculatedImports, setRecalculatedImports] = useState<DashboardImportRow[]>([]);
  const [recalculationLoading, setRecalculationLoading] = useState(false);
  const [recalculationError, setRecalculationError] = useState<string | null>(null);
  const [selectedFinancialSnapshot, setSelectedFinancialSnapshot] = useState<StoredDashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [periodRange, setPeriodRange] = useState("6");
  const [selectedPeriodEnd, setSelectedPeriodEnd] = useState("");

  useEffect(() => {
    let active = true;
    const companyId = ws.activeCompany?.id;
    async function load() {
      if (!companyId || !ws.activeFiscalYear?.start_date || !ws.activeFiscalYear?.end_date) { setImports([]); setLoadError(null); setLoading(false); return; }
      setLoading(true); setLoadError(null);
      const all: DashboardImportRow[] = [];
      let offset = 0;
      while (active) {
        const { data, error } = await supabase.from("balance_imports")
          .select("id, file_name, status, version, is_reference, period_start, period_end, validated_at, summary, column_mapping, excluded_rows")
          .eq("company_id", companyId)
          .eq("balance_type", "mensuelle").eq("amount_basis", "periodique")
          .in("status", ["brouillon", "analyse", "valide"])
          .order("period_end", { ascending: false }).range(offset, offset + 499);
        if (!active) return;
        if (error) { setImports([]); setLoadError("Les données financières n'ont pas pu être chargées."); setLoading(false); return; }
        const page = (data ?? []) as DashboardImportRow[];
        all.push(...page);
        if (page.length < 500) break;
        offset += 500;
      }
      if (active) { setImports(all); setLoading(false); }
    }
    void load();
    const channel = companyId
      ? supabase.channel(`dashboard-balance-${companyId}`)
          .on("postgres_changes", { event: "*", schema: "public", table: "balance_imports", filter: `company_id=eq.${companyId}` }, () => { void load(); })
          .subscribe()
      : null;
    return () => { active = false; if (channel) void supabase.removeChannel(channel); };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.start_date, ws.activeFiscalYear?.end_date]);

  const availablePeriods = useMemo(() => {
    const byPeriod = new Map<string, DashboardRecalculationRow>();
    imports
      .filter((item) => item.period_start >= (ws.activeFiscalYear?.start_date ?? "") && item.period_end <= (ws.activeFiscalYear?.end_date ?? "9999-12-31"))
      .filter((item) => (item.status === "valide" && item.is_reference) || item.status === "analyse")
      .sort((a, b) => a.period_end.localeCompare(b.period_end) || Number(b.status === "valide") - Number(a.status === "valide"))
      .forEach((item) => { if (!byPeriod.has(item.period_end)) byPeriod.set(item.period_end, item); });
    return [...byPeriod.keys()].sort().map((periodEnd) => ({ periodEnd, label: shortMonth(periodEnd) }));
  }, [imports, ws.activeFiscalYear?.start_date, ws.activeFiscalYear?.end_date]);
  const effectivePeriodEnd = selectedPeriodEnd && availablePeriods.some((item) => item.periodEnd === selectedPeriodEnd)
    ? selectedPeriodEnd
    : availablePeriods[availablePeriods.length - 1]?.periodEnd ?? "";
  const periodImports = useMemo(() => {
    if (!effectivePeriodEnd) return [];
    return imports.filter((item) =>
      item.period_start >= (ws.activeFiscalYear?.start_date ?? "") && item.period_end <= effectivePeriodEnd && item.period_end <= (ws.activeFiscalYear?.end_date ?? "9999-12-31")
      && ((item.period_end < effectivePeriodEnd && item.status === "valide" && item.is_reference)
      || (item.period_end === effectivePeriodEnd && ((item.status === "valide" && item.is_reference) || item.status === "analyse")))
    ).sort((a, b) => a.period_end.localeCompare(b.period_end));
  }, [imports, effectivePeriodEnd, ws.activeFiscalYear?.start_date, ws.activeFiscalYear?.end_date]);

  // Même recalcul et consolidation que la page Analyse : les anciens snapshots
  // stockés ne doivent jamais rendre les indicateurs du tableau de bord indisponibles.
  useEffect(() => {
    let active = true;
    async function recalculateSelectedPeriod() {
      if (!effectivePeriodEnd || !ws.activeFiscalYear?.start_date || periodImports.length === 0) {
        setRecalculatedImports([]);
        setSelectedFinancialSnapshot(null);
        setRecalculationError(null);
        return;
      }
      setRecalculationLoading(true);
      setSelectedFinancialSnapshot(null);
      setRecalculationError(null);
      try {
        const recalculated = await Promise.all(periodImports.map(async (item) => ({
          item,
          snapshot: await recalculateFinancialImport({
            id: item.id,
            column_mapping: item.column_mapping ?? null,
            excluded_rows: item.excluded_rows,
            period_start: item.period_start,
            period_end: item.period_end,
            summary: item.summary && typeof item.summary === "object" ? item.summary as Record<string, unknown> : null,
          }),
        })));
        const consolidated = consolidateMonthlyFinancialSources(recalculated.map(({ item, snapshot }) => ({
          periodStart: item.period_start,
          periodEnd: item.period_end,
          variables: snapshot.variables,
          openingVariables: snapshot.openingVariables,
          openingBalancesComplete: snapshot.openingBalancesComplete,
          assumedAbsentIds: snapshot.assumedAbsentIds,
          // Comme la page Analyse, une balance sélectionnée au statut "analyse"
          // peut produire une prévisualisation chiffrée. Elle reste explicitement
          // provisoire et ne devient jamais une référence validée.
          ready: item.period_end === effectivePeriodEnd && item.status === "analyse" ? true : snapshot.ready,
          sourceIssues: item.period_end === effectivePeriodEnd && item.status === "analyse"
            ? []
            : snapshot.ready ? [] : snapshot.issues,
        })), ws.activeFiscalYear.start_date, effectivePeriodEnd);
        const financialPeriod: FinancialPeriod = {
          variables: consolidated.variables,
          openingVariables: consolidated.openingVariables,
          openingBalancesComplete: consolidated.openingBalancesComplete,
          durationMonths: consolidated.durationMonths,
          tftProvided: false,
          structurallyAbsentVariables: consolidated.assumedAbsentIds,
          derivedVariableIds: consolidated.derivedIds,
          periodType: "periodique",
          yearToDateNetIncome: consolidated.yearToDateNetIncome,
        };
        const latest = recalculated.find(({ item }) => item.period_end === effectivePeriodEnd);
        if (!latest) throw new Error("La balance du mois sélectionné est introuvable.");
        const latestDate = new Date(effectivePeriodEnd + "T00:00:00.000Z");
        const previousMonthEnd = new Date(Date.UTC(latestDate.getUTCFullYear(), latestDate.getUTCMonth(), 0)).toISOString().slice(0, 10);
        const previousMonth = recalculated.find(({ item }) => item.period_end === previousMonthEnd) ?? null;
        const previousFinancialPeriod: FinancialPeriod | undefined = previousMonth ? {
          variables: previousMonth.snapshot.variables,
          openingVariables: previousMonth.snapshot.openingVariables,
          openingBalancesComplete: previousMonth.snapshot.openingBalancesComplete,
          durationMonths: 1,
          tftProvided: false,
          structurallyAbsentVariables: previousMonth.snapshot.assumedAbsentIds,
          derivedVariableIds: previousMonth.snapshot.derivedIds,
          periodType: "periodique",
        } : undefined;
        const previousIndicators = previousFinancialPeriod ? calculateFinancialIndicators(previousFinancialPeriod) : undefined;
        const indicators = calculateFinancialIndicators(financialPeriod, previousFinancialPeriod);
        const diagnostics = evaluateFinancialDiagnostics(financialPeriod, previousFinancialPeriod, indicators, previousIndicators);
        const alerts = evaluateFinancialAlerts(financialPeriod, previousFinancialPeriod, indicators, diagnostics);
        const controls = evaluateFinancialControls(financialPeriod, indicators, previousFinancialPeriod);
        const blockingControls = controls.filter((control) => control.severity === "critique" && (control.status === "ecart" || (control.id === "CTRL001" && control.status === "non_calculable")));
        const financialSnapshot: StoredDashboardSnapshot = {
          engineVersion: FINANCIAL_ENGINE_VERSION,
          durationMonths: consolidated.durationMonths,
          variables: consolidated.variables,
          indicators,
          alerts,
          diagnostics,
          controls,
          // Même critère de calcul que la page Analyse : ready décrit la
          // complétude du calcul, pas le statut métier de validation.
          // Le statut de validation reste contrôlé séparément pour le bandeau.
          ready: consolidated.complete && blockingControls.length === 0,
          issues: [
            ...consolidated.issues,
            ...consolidated.warnings,
            ...(latest.item.status === "analyse" ? ["La balance sélectionnée est encore en analyse : les indicateurs sont provisoires et ne constituent pas une situation validée."] : []),
            ...blockingControls.map((control) => control.message),
          ],
          comparisonStatus: previousMonth ? "compare" as const : "aucune_periode_comparable" as const,
          comparisonPeriodEnd: previousMonth?.item.period_end ?? null,
        };
        const result: DashboardImportRow[] = recalculated.map(({ item, snapshot }) => {
          if (item.period_end === effectivePeriodEnd) {
            return { ...item, summary: { ...(item.summary && typeof item.summary === "object" ? item.summary as Record<string, unknown> : {}), financialSnapshot } };
          }
          const monthPeriod: FinancialPeriod = {
            variables: snapshot.variables,
            openingVariables: snapshot.openingVariables,
            openingBalancesComplete: snapshot.openingBalancesComplete,
            durationMonths: 1,
            tftProvided: false,
            structurallyAbsentVariables: snapshot.assumedAbsentIds,
            derivedVariableIds: snapshot.derivedIds,
            periodType: "periodique",
          };
          const monthIndicators = calculateFinancialIndicators(monthPeriod);
          const monthControls = evaluateFinancialControls(monthPeriod, monthIndicators);
          const historicalSnapshot = {
            engineVersion: FINANCIAL_ENGINE_VERSION,
            durationMonths: 1,
            variables: snapshot.variables,
            indicators: monthIndicators,
            alerts: [],
            diagnostics: [],
            controls: monthControls,
            ready: snapshot.ready,
            issues: snapshot.issues,
          };
          return { ...item, summary: { ...(item.summary && typeof item.summary === "object" ? item.summary as Record<string, unknown> : {}), financialSnapshot: historicalSnapshot } };
        });
        if (active) {
          setRecalculatedImports(result);
          setSelectedFinancialSnapshot(financialSnapshot);
        }
      } catch (error) {
        if (active) {
          setRecalculatedImports([]);
          setSelectedFinancialSnapshot(null);
          setRecalculationError(error instanceof Error ? error.message : "Le recalcul du tableau de bord a échoué.");
        }
      } finally {
        if (active) setRecalculationLoading(false);
      }
    }
    void recalculateSelectedPeriod();
    return () => { active = false; };
  }, [effectivePeriodEnd, periodImports, ws.activeFiscalYear?.start_date]);

  const summary = useMemo(() => buildDashboardSummary(recalculatedImports), [recalculatedImports]);
  const snapshot = selectedFinancialSnapshot ?? summary.latestSnapshot;
  const vars = snapshot?.variables ?? {};
  const ind = snapshot?.indicators;
  const revenue = n(vars.V310), net = n(vars.V342);
  const marginNet = n(ind?.IND008?.value);
  const treasury = n(ind?.IND017?.value);
  const frng = n(ind?.IND013?.value), bfr = n(ind?.IND016?.value);
  const liquidity = n(ind?.IND018?.value), debt = n(ind?.IND021?.value);
  const latest = recalculatedImports.find((item) => item.period_end === effectivePeriodEnd) ?? summary.latestFinancialImport;
  const latestValidated = summary.latestValidated;
  const period = latest?.period_end ?? null;
  const periodText = shortMonth(period);
  const company = ws.activeCompany?.name ?? "Entreprise";
  const profileName = ws.profile?.full_name || ws.user.email?.split("@")[0] || "Administrateur";
  const points = summary.evolution.slice(-Number(periodRange));
  const previous = points.length > 1 ? points[points.length - 2] : null;
  const revenueTrend = change(revenue, previous?.revenue ?? null);
  const netTrend = change(net, previous?.netIncome ?? null);
  const marginPrevious = previous?.revenue && previous.netIncome !== null ? previous.netIncome / previous.revenue * 100 : null;
  const marginTrend = marginNet !== null && marginPrevious !== null ? marginNet - marginPrevious : null;
  const cashTrend = change(treasury, previous?.netCash ?? null);
  const frngTrend = change(frng, previous?.frng ?? null);
  const bfrTrend = change(bfr, previous?.bfr ?? null);
  const debtTrend = null;
  const isHealthy = latest?.status === "valide" && latest.is_reference === true
    && net !== null && net > 0 && treasury !== null && treasury >= 0 && (liquidity === null || liquidity >= 1);
  const lastUpdated = latestValidated?.validated_at ? new Date(latestValidated.validated_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }) : dateLabel(latest?.period_end);
  const cards = [
    { label: "CA", sub: "Chiffre d'affaires", value: money(revenue), animatedValue: revenue, formatAnimated: (v: number) => money(v), icon: BriefcaseBusiness, trend: revenueTrend, spark: points.map(p => p.revenue), inverse: false },
    { label: "Résultat net", sub: "Résultat de l'exercice", value: money(net), animatedValue: net, formatAnimated: (v: number) => money(v), icon: Percent, trend: netTrend, spark: points.map(p => p.netIncome), inverse: false },
    { label: "Marge nette", sub: "Résultat net / CA", value: marginNet === null ? "Non disponible" : `${fmt(marginNet, 1)} %`, animatedValue: marginNet, formatAnimated: (v: number) => `${fmt(v, 1)} %`, icon: Activity, trend: marginTrend, spark: points.map(p => p.revenue && p.netIncome !== null ? p.netIncome / p.revenue * 100 : null), inverse: false, points: true },
    { label: "Trésorerie", sub: "Trésorerie nette", value: money(treasury), animatedValue: treasury, formatAnimated: (v: number) => money(v), icon: Wallet, trend: cashTrend, spark: points.map(p => p.netCash), inverse: false },
    { label: "FRNG", sub: "Fonds de roulement net global", value: money(frng), animatedValue: frng, formatAnimated: (v: number) => money(v), icon: Layers3, trend: frngTrend, spark: points.map(p => p.frng), inverse: false },
    { label: "BFR", sub: "Besoin en fonds de roulement", value: money(bfr), animatedValue: bfr, formatAnimated: (v: number) => money(v), icon: Activity, trend: bfrTrend, spark: points.map(p => p.bfr), inverse: true },
    { label: "Liquidité", sub: "Ratio de liquidité générale", value: liquidity === null ? "Non disponible" : fmt(liquidity, 2), animatedValue: liquidity, formatAnimated: (v: number) => fmt(v, 2), icon: Droplets, trend: null, spark: [], inverse: false },
    { label: "Endettement", sub: debt === null ? (ind?.IND021?.explanation ?? "Données nécessaires au calcul indisponibles.") : "Ratio d'endettement financier", value: debt === null ? "Non disponible" : `${fmt(debt, 1)} %`, animatedValue: debt, formatAnimated: (v: number) => `${fmt(v, 1)} %`, icon: Landmark, trend: debtTrend, spark: [], inverse: true },
  ];
  const alertItems = (snapshot?.alerts ?? []).slice(0, 3).map(a => ({ title: a.name, detail: a.message, severity: a.severity }));
  const diagnostics = (snapshot?.diagnostics ?? []).filter(d => d.severity !== "info").slice(0, 3);
  const attention = alertItems.length ? alertItems : diagnostics.map(d => ({ title: d.name, detail: d.message, severity: d.severity }));
  const customerDelay = n(ind?.IND024?.value);
  if (attention.length < 3 && customerDelay !== null && customerDelay > 45) attention.push({ title: "Créances clients", detail: `Délai moyen de recouvrement : ${fmt(customerDelay, 0)} jours.`, severity: "attention" });
  const operating = revenue !== null && n(vars.V327) !== null ? revenue - (n(vars.V327) as number) : null;
  const financial = n(vars.V331) !== null && n(vars.V332) !== null && n(vars.V328) !== null ? (n(vars.V331) as number) + (n(vars.V332) as number) - (n(vars.V328) as number) : null;
  const tax = n(vars.V341), distribution = [operating, financial, tax, net];
  const distTotal = distribution.every(v => v !== null) ? (distribution as number[]).reduce((a, b) => a + b, 0) : null;
  const distributionValid = revenue !== null && revenue > 0 && distTotal !== null && distribution.every(v => v >= 0) && Math.abs(distTotal - revenue) / revenue < 0.05;
  const distributionParts = distributionValid ? (distribution as number[]).map((v, i) => ({ label: ["Charges d'exploitation", "Charges financières nettes", "Impôts", "Résultat net"][i], value: v / (distTotal as number) * 100 })) : [];
  const donut = distributionParts.length ? `conic-gradient(#102D66 0% ${distributionParts[0]!.value}%, #174B9B ${distributionParts[0]!.value}% ${distributionParts[0]!.value + distributionParts[1]!.value}%, #8BB0E2 ${distributionParts[0]!.value + distributionParts[1]!.value}% ${distributionParts[0]!.value + distributionParts[1]!.value + distributionParts[2]!.value}%, #C8D9F0 ${distributionParts[0]!.value + distributionParts[1]!.value + distributionParts[2]!.value}% 100%)` : "conic-gradient(#E8EDF5 0% 100%)";
  const chartValues = points.map(p => p.revenue);
  const chartMax = Math.max(0, ...chartValues.filter((v): v is number => v !== null)) * 1.12;
  const initials = profileName.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
  const visibleCards = cards.filter(card => !search.trim() || `${card.label} ${card.sub}`.toLocaleLowerCase("fr-FR").includes(search.trim().toLocaleLowerCase("fr-FR")));

  if (ws.loading) return <div className="p-8 text-sm text-[#718096]">Préparation de votre espace financier…</div>;
  if (!ws.activeCompany) return <div className="p-8"><h1 className="text-2xl font-bold text-[#102B5A]">Bienvenue dans FISFIN</h1><p className="mt-2 text-sm text-[#718096]">Sélectionnez une entreprise pour consulter son tableau de bord.</p><Button asChild className="mt-4"><Link to="/imports">Importer une balance</Link></Button></div>;

  return <div className="fisfin-reference-dashboard min-h-screen bg-[#F1F4FA] text-[#102044]">
    <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
      <SheetContent side="left" className="w-[260px] border-0 bg-[#071D49] p-0 text-white" aria-describedby={undefined}>
        <SheetTitle className="sr-only">Navigation FISFIN</SheetTitle>
        <div className="flex h-full flex-col p-4">
          <Brand />
          <nav className="mt-8 flex-1 space-y-2">
            <NavLink to="/tableau-de-bord" label="Tableau de bord" icon={ChartNoAxesColumnIncreasing} active onClick={() => setMobileMenuOpen(false)} />
            <NavLink to="/analyse-financiere" label="Analyses" icon={Activity} onClick={() => setMobileMenuOpen(false)} />
            <NavLink to="/rapports" label="Rapports" icon={Folder} onClick={() => setMobileMenuOpen(false)} />
            <NavLink to="/profil" label="Paramètres" icon={Settings} onClick={() => setMobileMenuOpen(false)} />
          </nav>
        </div>
      </SheetContent>
    </Sheet>
    <aside className="fisfin-reference-sidebar fixed inset-y-0 left-0 z-30 hidden w-[208px] flex-col bg-[#071D49] px-[13px] pb-4 pt-[20px] text-white lg:flex">
      <Brand />
      <nav className="mt-[31px] space-y-[7px]">
        <NavLink to="/tableau-de-bord" label="Tableau de bord" icon={ChartNoAxesColumnIncreasing} active />
        <NavLink to="/analyse-financiere" label="Analyses" icon={Activity} />
        <NavLink to="/rapports" label="Rapports" icon={Folder} />
        <NavLink to="/profil" label="Paramètres" icon={Settings} />
      </nav>
      <div className="mt-auto rounded-[12px] border border-[#34558A] bg-[#102B60] px-[12px] py-[13px]">
        <div className="flex items-center gap-2"><span className="flex h-[27px] w-[27px] items-center justify-center rounded-full bg-[#E6F0FF] text-[#16458D]"><Activity className="h-4 w-4" /></span><div><p className="text-[11px] font-bold">Période de clôture</p><p className="text-[10px] text-[#AFC2E1]">{periodText}</p></div></div>
        <p className="mt-3 text-[10px] leading-4 text-[#AFC2E1]">Balance importée le {latestValidated?.validated_at ? new Date(latestValidated.validated_at).toLocaleDateString("fr-FR") : "Non disponible"}</p>
        <Link to="/imports" className="mt-3 flex h-[30px] items-center justify-center rounded-[7px] border border-[#5B79A8] text-[10px] font-semibold hover:bg-white/10">Voir l'historique</Link>
      </div>
      <div className="mt-[27px] flex items-center gap-2 border-t border-white/10 pt-3">
        <span className="flex h-[36px] w-[36px] items-center justify-center rounded-full border border-[#5274A9] bg-[#12356E] text-[12px] font-bold">{initials}</span>
        <div className="min-w-0 flex-1"><p className="truncate text-[11px] font-semibold">{company}</p><p className="text-[10px] text-[#AFC2E1]">{profileName}</p></div>
        <button type="button" aria-label="Se déconnecter" onClick={() => void supabase.auth.signOut()} className="text-[#AFC2E1] hover:text-white"><LogOut className="h-4 w-4" /></button>
      </div>
    </aside>

    <main className="min-h-screen min-w-0 lg:ml-[208px]">
      <div className="mx-auto max-w-[1600px] px-[18px] pb-5 pt-[11px] sm:px-5 xl:px-[18px]">
        <header className="flex min-h-[82px] items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <button type="button" onClick={() => setMobileMenuOpen(true)} className="mt-2 rounded-lg border border-[#D9E1EE] bg-white p-2 text-[#12366F] lg:hidden" aria-label="Ouvrir le menu"><Menu className="h-4 w-4" /></button>
            <div className="min-w-0">
              <p className="text-[10px] text-[#75839A]">Accueil&nbsp; / &nbsp;<span className="font-semibold text-[#263957]">Tableau de bord</span></p>
              <h1 className="mt-[5px] truncate text-[24px] font-bold leading-[1.12] tracking-[-.5px] text-[#10244C]">Bonjour, {company}</h1>
              <p className="mt-[6px] text-[11px] text-[#64748B]">Vue d'ensemble&nbsp; • &nbsp;<span className="capitalize">{periodText}</span></p>
              <label className="mt-2 inline-flex h-[32px] items-center gap-2 rounded-[8px] border border-[#D6DEEA] bg-white px-3 text-[11px] font-semibold text-[#29446E] shadow-[0_1px_2px_rgba(16,36,76,.03)]">
                <span className="text-[#75839A]">Période</span>
                <select aria-label="Filtrer le tableau de bord par mois" value={effectivePeriodEnd} onChange={(event) => setSelectedPeriodEnd(event.target.value)} className="max-w-[150px] bg-transparent capitalize text-[#102B5A] outline-none">
                  {availablePeriods.map((item) => <option key={item.periodEnd} value={item.periodEnd}>{item.label}</option>)}
                </select>
              </label>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-[10px]">
            <div className="hidden items-center gap-3 sm:flex">
              <label className="flex h-[32px] w-[200px] items-center gap-2 rounded-[8px] border border-[#D6DEEA] bg-white px-2.5 text-[#7A8799] shadow-[0_1px_2px_rgba(16,36,76,.03)]">
                <Search className="h-4 w-4" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher..." className="w-full bg-transparent text-[11px] text-[#1A2D4E] outline-none placeholder:text-[#8792A3]" />
              </label>
              <button type="button" aria-label="Voir les points d’attention" onClick={() => document.getElementById("fisfin-attention")?.scrollIntoView({ behavior: "smooth", block: "center" })} className="relative flex h-[32px] w-[36px] items-center justify-center rounded-[8px] border border-[#D6DEEA] bg-white text-[#1B3159]"><Bell className="h-4 w-4" />{attention.length > 0 && <i className="absolute right-[7px] top-[5px] h-[6px] w-[6px] rounded-full bg-[#D94C54]" />}</button>
            </div>
            <div className="flex items-center gap-2">
              <Button asChild className="h-[34px] rounded-[8px] bg-[#09285E] px-[13px] text-[11px] font-semibold text-white shadow-sm hover:bg-[#123B7D]"><Link to="/imports"><span className="mr-2 inline-block">↥</span>Importer une balance</Link></Button>
              <Button type="button" variant="outline" onClick={() => window.print()} className="h-[34px] rounded-[8px] border-[#AAB8CD] bg-white px-[13px] text-[11px] font-semibold text-[#17335F] hover:bg-[#F7F9FC]"><FileText className="mr-2 h-[14px] w-[14px]" />Exporter PDF</Button>
            </div>
          </div>
        </header>

        {(loadError || recalculationError || recalculationLoading) && <div role="status" className={`mt-3 rounded-lg border px-4 py-3 text-xs ${loadError || recalculationError ? "border-amber-200 bg-amber-50 text-amber-900" : "border-blue-100 bg-blue-50 text-blue-900"}`}>
          {loadError ? loadError : recalculationError ? `Les indicateurs du tableau de bord n'ont pas pu être recalculés : ${recalculationError}` : "Recalcul des indicateurs de la période sélectionnée…"}
        </div>}

        <section className="relative mt-[10px] flex min-h-[95px] flex-col justify-between gap-4 overflow-hidden rounded-[11px] bg-gradient-to-r from-[#09265B] via-[#071F51] to-[#0D3478] px-[22px] py-[15px] text-white shadow-[0_2px_5px_rgba(8,31,78,.12)] sm:flex-row sm:items-center">
          <div className="pointer-events-none absolute -right-8 -top-14 h-48 w-64 rotate-[-24deg] border-l border-white/10 opacity-60" />
          <div className="relative flex min-w-0 items-center gap-4">
            <ShieldCheck className="h-[42px] w-[42px] shrink-0 text-white" strokeWidth={1.8} />
            <div><h2 className="text-[19px] font-bold leading-tight">{loading ? "Analyse en cours" : latest?.status === "analyse" ? "Résultats provisoires" : isHealthy ? "Situation saine" : net === null || treasury === null ? "Situation à compléter" : "Situation à surveiller"}</h2>
              <p className="mt-1 max-w-[420px] text-[12px] leading-[18px] text-[#D1DDF1]">{latest?.status === "analyse" ? "Les indicateurs sont calculés sur la balance sélectionnée, mais celle-ci n'est pas encore validée." : net === null || treasury === null ? "Les indicateurs disponibles ne permettent pas encore de confirmer la situation financière." : isHealthy ? `Votre entreprise présente des indicateurs financiers équilibrés en ${periodText}.` : "Certains indicateurs nécessitent une attention particulière pour sécuriser l'équilibre financier."}</p>
            </div>
          </div>
          <div className="relative flex flex-wrap items-center gap-4 sm:gap-5">
            <div className="min-w-[100px]"><p className="text-[10px] text-[#B5C7E5]">Liquidité générale</p><p className="mt-1 text-[16px] font-bold">{liquidity === null ? "Non disponible" : `${fmt(liquidity, 2)} x`}</p></div>
            <span className="hidden h-8 w-px bg-white/25 sm:block" />
            <div className="min-w-[112px]"><p className="text-[10px] text-[#B5C7E5]">Dernière mise à jour</p><p className="mt-1 text-[14px] font-bold">{lastUpdated}</p></div>
            <Button asChild variant="secondary" className="h-[34px] rounded-[8px] bg-white px-4 text-[11px] font-bold text-[#102B5A] hover:bg-[#EAF1FC]"><Link to="/analyse-financiere">Voir le diagnostic <ArrowRight className="ml-2 h-3.5 w-3.5" /></Link></Button>
          </div>
        </section>

        {loadError && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{loadError}</p>}
        <section aria-label="Indicateurs financiers clés" className="mt-[14px] grid grid-cols-1 gap-[10px] sm:grid-cols-2 xl:grid-cols-4">
          {visibleCards.map((card, index) => <article key={card.label} style={{ animationDelay: (index * 65) + "ms" }} className="fisfin-metric-enter group relative min-h-[140px] rounded-[11px] border border-[#E5EAF2] bg-white px-[12px] pb-[10px] pt-[11px] shadow-[0_2px_7px_rgba(22,47,87,.045)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-[10px]">
                <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-[#EDF3FC] text-[#174B9B]"><card.icon className="h-[19px] w-[19px]" strokeWidth={2} /></span>
                <div className="min-w-0"><p className="text-[12px] font-bold text-[#172849]">{card.label}</p><p className="truncate text-[10px] text-[#65748B]">{card.sub}</p></div>
              </div>
              <Link to="/analyse-financiere" aria-label="Voir le détail de l’indicateur" className="rounded p-1 text-[#50617C] hover:bg-[#EDF3FC]"><ArrowRight className="h-4 w-4" /></Link>
            </div>
            <p className="mt-[10px] truncate text-[clamp(18px,2vw,27px)] font-bold leading-[1.1] tracking-[-.6px] text-[#0C2048] tabular-nums"><AnimatedDashboardValue value={card.animatedValue} formatValue={card.formatAnimated}/></p>
            <div className="mt-[9px] flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2"><Trend value={card.trend} inverse={card.inverse} /><span className="truncate text-[10px] text-[#6D7889]">vs mois précédent</span></div>
              <Sparkline values={card.spark} positive={!card.inverse} />
            </div>
          </article>)}
          {visibleCards.length === 0 && <p className="col-span-full rounded-[10px] border border-dashed border-[#CCD6E5] bg-white p-5 text-center text-xs text-[#75839A]">Aucun indicateur ne correspond à cette recherche.</p>}
        </section>

        <section className="mt-[13px] grid grid-cols-1 items-stretch gap-[11px] xl:grid-cols-[1.45fr_1.02fr_.88fr]">
          <article className="min-h-[187px] rounded-[10px] border border-[#E5EAF2] bg-white px-[12px] pb-[9px] pt-[10px] shadow-[0_2px_7px_rgba(22,47,87,.04)]">
            <div className="flex items-start justify-between gap-3"><div><h2 className="text-[12px] font-bold text-[#172849]">Évolution du chiffre d'affaires</h2><p className="mt-1 text-[10px] text-[#6D7889]">En FCFA • {periodRange} derniers mois</p></div><Select value={periodRange} onValueChange={setPeriodRange}><SelectTrigger className="h-[27px] w-[132px] rounded-[7px] border-[#D6DEEA] px-2 text-[10px] text-[#263957]"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="3">3 derniers mois</SelectItem><SelectItem value="6">6 derniers mois</SelectItem><SelectItem value="12">12 derniers mois</SelectItem></SelectContent></Select></div>
            <div className="mt-[10px] flex h-[119px]">
              <div className="flex w-[29px] flex-col justify-between pb-[18px] text-[9px] text-[#6D7889]"><span>{fmt(chartMax * .8 / 1_000_000, 0)}M</span><span>{fmt(chartMax * .6 / 1_000_000, 0)}M</span><span>{fmt(chartMax * .4 / 1_000_000, 0)}M</span><span>0</span></div>
              <div className="relative flex min-w-0 flex-1 flex-col">
                <div className="absolute inset-x-0 top-0 bottom-[18px] flex flex-col justify-between"><i className="border-t border-[#EDF1F6]" /><i className="border-t border-[#EDF1F6]" /><i className="border-t border-[#EDF1F6]" /><i className="border-t border-[#D8E0EB]" /></div>
                <div className="relative z-[1] flex min-h-0 flex-1 items-end justify-around gap-2 px-2">
                  {points.map((p, i) => <div key={p.periodEnd} style={{ animationDelay: (i * 90) + "ms" }} className="fisfin-chart-column flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                    <div className="flex h-full w-full items-end justify-center">{p.revenue !== null && chartMax > 0 && <div title={money(p.revenue)} className={`fisfin-chart-bar w-full max-w-[32px] rounded-t-[3px] ${i === points.length - 1 ? "bg-[#08265F]" : "bg-[#315EA8]"}`} style={{ height: `${Math.max(2, p.revenue / chartMax * 100)}%` }} />}</div>
                    <span className="mt-[4px] whitespace-nowrap text-[9px] capitalize text-[#6D7889]">{p.label.replace(" ", ".")}</span>
                  </div>)}
                  {points.length === 0 && <p className="mb-8 text-[11px] text-[#8994A5]">Aucune donnée mensuelle disponible</p>}
                </div>
              </div>
            </div>
          </article>

          <article className="min-h-[187px] rounded-[10px] border border-[#E5EAF2] bg-white px-[12px] pb-[10px] pt-[10px] shadow-[0_2px_7px_rgba(22,47,87,.04)]">
            <h2 className="text-[12px] font-bold text-[#172849]">Répartition du résultat</h2><p className="mt-1 text-[10px] text-[#6D7889]">En % du CA • {periodText}</p>
            <div className="mt-[9px] flex items-center gap-3">
              <div className="fisfin-result-donut relative flex h-[116px] w-[116px] shrink-0 items-center justify-center rounded-full" style={{ background: donut }}>
                <div className="flex h-[68px] w-[68px] flex-col items-center justify-center rounded-full bg-white text-center"><strong className="text-[17px] leading-tight text-[#132B5B]">{marginNet === null ? "—" : `${fmt(marginNet, 1)} %`}</strong><span className="mt-0.5 text-[8px] text-[#53627A]">Marge nette</span></div>
              </div>
              <div className="min-w-0 flex-1 space-y-[8px]">
                {distributionValid ? distributionParts.map((part, i) => <div key={part.label} className="flex items-center gap-1.5 text-[9px]"><i className={`h-[8px] w-[8px] shrink-0 rounded-full ${["bg-[#102D66]","bg-[#174B9B]","bg-[#8BB0E2]","bg-[#C8D9F0]"][i]}`} /><span className="min-w-0 flex-1 truncate text-[#53627A]">{part.label}</span><b className="text-[#263957]">{fmt(part.value, 1)} %</b></div>) : <p className="text-[10px] leading-4 text-[#8793A5]">Répartition détaillée indisponible avec les données importées.</p>}
              </div>
            </div>
          </article>

          <article id="fisfin-attention" className="min-h-[187px] rounded-[10px] border border-[#E5EAF2] bg-white px-[12px] pb-[9px] pt-[10px] shadow-[0_2px_7px_rgba(22,47,87,.04)]">
            <div className="flex items-center justify-between gap-2"><div><h2 className="text-[12px] font-bold text-[#172849]">Points d'attention</h2><p className="mt-1 text-[10px] text-[#6D7889]">À surveiller</p></div><span className="rounded-[6px] bg-[#0D3478] px-2 py-1 text-[9px] font-semibold text-white">{attention.length} alerte{attention.length > 1 ? "s" : ""}</span></div>
            <div className="mt-[8px] space-y-[6px]">
              {attention.slice(0, 2).map((item, i) => <div key={item.title + i} className="flex items-center gap-2 rounded-[7px] border border-[#E9EDF4] bg-[#FBFCFE] px-2 py-[7px]">
                <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#EAF1FC] text-[#28599B]"><CircleAlert className="h-[13px] w-[13px]" /></span>
                <div className="min-w-0 flex-1"><p className="truncate text-[10px] font-bold text-[#263957]">{item.title}</p><p className="truncate text-[9px] text-[#758196]">{item.detail}</p></div>
                <span className={`shrink-0 rounded px-1.5 py-1 text-[9px] font-semibold ${item.severity === "critique" ? "bg-[#FCEBEC] text-[#B74750]" : "bg-[#E7F5EF] text-[#2A9671]"}`}>{item.severity === "critique" ? "Critique" : "À suivre"}</span>
              </div>)}
              {attention.length === 0 && <div className="flex items-center gap-2 rounded-[7px] bg-[#F5F8FC] px-2 py-3 text-[10px] text-[#53627A]"><CircleCheck className="h-4 w-4 text-[#26956D]" />Aucune alerte prioritaire détectée.</div>}
            </div>
            <Link to="/analyse-financiere" className="mt-[7px] flex h-[28px] items-center justify-between rounded-[7px] border border-[#DCE4F0] bg-[#F2F6FC] px-2.5 text-[10px] font-semibold text-[#193A70] hover:bg-[#E8F0FB]">Voir le rapport complet <ArrowRight className="h-3.5 w-3.5" /></Link>
          </article>
        </section>
      </div>
    </main>
    <style>{`
      .fisfin-reference-dashboard { font-family: Inter, system-ui, sans-serif; }\n      .fisfin-metric-enter { opacity:0; animation:fisfin-metric-enter .6s cubic-bezier(.2,.7,.2,1) forwards; transition:transform .22s ease,box-shadow .22s ease,border-color .22s ease; }\n      .fisfin-metric-enter:hover { transform:translateY(-3px); border-color:#B9CCE6; box-shadow:0 9px 22px rgba(16,43,96,.10); }\n      @keyframes fisfin-metric-enter { from { opacity:0; transform:translateY(13px); } to { opacity:1; transform:translateY(0); } }\n      .fisfin-reference-dashboard .sparkline-polyline { stroke-dasharray:140; stroke-dashoffset:140; animation:fisfin-sparkline-draw 1.1s ease-out .25s forwards; }\n      @keyframes fisfin-sparkline-draw { to { stroke-dashoffset:0; } }\n      .fisfin-chart-column { opacity:0; animation:fisfin-column-enter .45s ease-out forwards; }\n      .fisfin-chart-bar { transform:scaleY(0); transform-origin:bottom; animation:fisfin-bar-grow .9s cubic-bezier(.2,.7,.2,1) .12s forwards; transition:filter .2s ease; }\n      .fisfin-chart-bar:hover { filter:brightness(1.16); }\n      .fisfin-result-donut { opacity:.45; transform:scale(.82) rotate(-18deg); animation:fisfin-donut-reveal .95s cubic-bezier(.2,.7,.2,1) .15s forwards; }\n      @keyframes fisfin-column-enter { to { opacity:1; } }\n      @keyframes fisfin-bar-grow { to { transform:scaleY(1); } }\n      @keyframes fisfin-donut-reveal { to { opacity:1; transform:scale(1) rotate(0); } }\n      @media(prefers-reduced-motion:reduce){.fisfin-metric-enter{opacity:1;animation:none;transition:none}.fisfin-metric-enter:hover{transform:none}.fisfin-reference-dashboard .sparkline-polyline{animation:none;stroke-dashoffset:0}.fisfin-chart-column,.fisfin-chart-bar,.fisfin-result-donut{opacity:1;animation:none;transform:none}}
      .fisfin-reference-sidebar { box-shadow: 2px 0 12px rgba(4,20,52,.08); }
      @media (max-width: 1279px) {
        .fisfin-reference-dashboard main > div { padding-left: 14px; padding-right: 14px; }
      }
      @media print {
        @page { size: A4 landscape; margin: 8mm; }
        html, body { background: #F1F4FA !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        .fisfin-reference-sidebar, header button, header a, [data-radix-collection-item] { display: none !important; }
        .fisfin-reference-dashboard main { margin-left: 0 !important; }
        .fisfin-reference-dashboard main > div { max-width: none !important; padding: 0 !important; }
        article, section { break-inside: avoid; }
      }
      @media (max-width: 639px) {
        .fisfin-reference-dashboard main > div > header { min-height: auto; padding-bottom: 12px; }
        .fisfin-reference-dashboard main > div > header > div:last-child { align-items: flex-start; }
      }
    `}</style>
  </div>;
}

function Brand() {
  return <Link to="/" aria-label="Retour à l’accueil FISFIN" title="Accueil FISFIN" className="flex h-[112px] shrink-0 items-center justify-center rounded-xl bg-white p-1.5 shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B9BD5]"><Logo className="h-[104px] w-[112px] object-contain" /></Link>;
}
