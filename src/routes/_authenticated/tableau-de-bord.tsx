import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Download, Plus, Menu, ChartNoAxesColumnIncreasing, TriangleAlert, CircleCheck } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { supabase } from "@/integrations/supabase/client";
import { buildDashboardSummary, type DashboardImportRow } from "@/lib/accounting/dashboard-metrics";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({ meta: [
    { title: "Tableau de bord | FISFIN" },
    { name: "description", content: "Tableau de bord financier de votre entreprise." },
  ] }),
  component: Dashboard,
});

function amount(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.round(value).toLocaleString("fr-FR").replace(/[\\u202f\\u00a0]/g, " ");
}
function dateFr(value?: string | null) {
  if (!value) return "Non disponible";
  return new Date(value + "T00:00:00Z").toLocaleDateString("fr-FR", {
    day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  });
}
function percent(value: number | null, revenue: number | null) {
  if (value === null || revenue === null || revenue <= 0) return null;
  return (value / revenue * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
}
function numeric(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function money(value: number | null) {
  return value === null ? "Non disponible" : `${amount(value)} FCFA`;
}
function Badge({ children, tone = "blue" }: { children: string; tone?: "blue" | "orange" | "gray" }) {
  const styles = tone === "orange" ? "bg-[#FEF3E2] text-[#B45309]" : tone === "gray" ? "bg-[#F4F6F9] text-[#6B778C]" : "bg-[#EAF1FA] text-[#1E5AA8]";
  return <span className={`inline-flex shrink-0 rounded-full px-[10px] py-1 text-[11px] font-bold ${styles}`}>{children}</span>;
}

function Dashboard() {
  const ws = useWorkspace();
  const [imports, setImports] = useState<DashboardImportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const companyId = ws.activeCompany?.id;
      const fiscalYearId = ws.activeFiscalYear?.id;
      if (!companyId || !fiscalYearId) {
        setImports([]); setLoadError(null); setLoading(false); return;
      }
      setLoading(true); setLoadError(null);
      const all: DashboardImportRow[] = [];
      let offset = 0;
      const pageSize = 500;
      while (active) {
        const { data, error } = await supabase.from("balance_imports")
          .select("id, file_name, status, version, is_reference, period_start, period_end, validated_at, summary")
          .eq("company_id", companyId).eq("fiscal_year_id", fiscalYearId)
          .eq("balance_type", "mensuelle").eq("amount_basis", "periodique")
          .in("status", ["brouillon", "analyse", "valide"])
          .order("period_end", { ascending: false }).range(offset, offset + pageSize - 1);
        if (!active) return;
        if (error) {
          setImports([]); setLoadError("Les données financières n'ont pas pu être chargées."); setLoading(false); return;
        }
        const page = (data ?? []) as DashboardImportRow[];
        all.push(...page);
        if (page.length < pageSize) break;
        offset += pageSize;
      }
      if (!active) return;
      setImports(all); setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id]);

  const summary = useMemo(() => buildDashboardSummary(imports), [imports]);
  const snapshot = summary.latestSnapshot;
  const variables = snapshot?.variables ?? {};
  const indicators = snapshot?.indicators;
  const revenue = numeric(variables.V310);
  const ebe = numeric(variables.V323);
  const net = numeric(variables.V342);
  const frng = numeric(indicators?.IND013?.value);
  const bfr = numeric(indicators?.IND016?.value);
  const netCash = numeric(indicators?.IND017?.value);
  const liquidity = numeric(indicators?.IND018?.value);
  const latest = summary.latestFinancialImport;
  const periodDate = latest?.period_end ?? null;
  const periodLabel = dateFr(periodDate);
  const companyName = ws.activeCompany?.name ?? "Entreprise non sélectionnée";
  const marginEbe = percent(ebe, revenue);
  const marginNet = percent(net, revenue);
  const isPreview = latest !== null && latest.status !== "valide";
  const hasBalanceHistory = summary.evolution.length;
  const chartPoints = summary.evolution.slice(-12);
  const validChartPoints = chartPoints.filter((point) => typeof point.revenue === "number" && Number.isFinite(point.revenue));
  const chartMax = Math.max(0, ...validChartPoints.map((point) => point.revenue ?? 0)) * 1.12;

  const kpis = [
    { label: "Chiffre d'affaires", value: revenue, note: periodDate ? `Période arrêtée au ${periodLabel}` : "Période non disponible", status: revenue === null ? "Non disponible" : "Calculé", tone: revenue === null ? "gray" as const : "blue" as const },
    { label: "EBE", value: ebe, note: marginEbe === null ? "Marge EBE : Non disponible" : `Marge EBE : ${marginEbe}% du CA`, status: ebe === null ? "Non disponible" : "Calculé", tone: ebe === null ? "gray" as const : "blue" as const },
    { label: "Résultat net", value: net, note: marginNet === null ? "Marge nette : Non disponible" : `Marge nette : ${marginNet}% du CA`, status: net === null ? "Non disponible" : "Calculé", tone: net === null ? "gray" as const : "blue" as const },
    { label: "Trésorerie nette", value: netCash, note: netCash === null ? "Non disponible" : "À confirmer avec les relevés bancaires", status: netCash === null ? "Non disponible" : "À vérifier", tone: netCash === null ? "gray" as const : "orange" as const },
  ];

  const narrative = [
    { title: "Activité", text: revenue === null ? "chiffre d'affaires non disponible sur la période." : `chiffre d'affaires de ${amount(revenue)} FCFA sur la période.` },
    { title: "Rentabilité", text: ebe === null || net === null ? "EBE ou résultat net non disponible pour conclure." : ebe > 0 && net > 0 ? `EBE et résultat net positifs, marges de ${marginEbe ?? "Non disponible"}% et ${marginNet ?? "Non disponible"}%.` : "L'EBE ou le résultat net n'est pas positif sur la période." },
    { title: "Liquidité", text: liquidity === null ? "ratio de liquidité générale non disponible." : liquidity >= 1 ? `ratio de ${liquidity.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} x, les actifs courants couvrent les dettes à court terme.` : `ratio de ${liquidity.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} x, couverture des dettes à court terme insuffisante.` },
    { title: "Équilibre", text: frng === null ? "conclusion impossible sans le FRNG." : bfr === null || netCash === null ? "lecture partielle : un indicateur d'équilibre est indisponible." : "FRNG, BFR et trésorerie nette sont disponibles pour lecture." },
  ];

  const attentionItems = [
    ...(bfr !== null || netCash !== null ? ["BFR et trésorerie marqués « À vérifier » : à confirmer avant validation."] : []),
    ...(frng === null ? ["FRNG non disponible : compléter les capitaux permanents et immobilisations."] : []),
    ...(isPreview ? ["Prévisualisation non validée : ce dashboard n'est pas un document officiel."] : []),
  ];

  if (ws.loading) return <div className="p-7 text-sm text-[#6B778C]">Préparation de votre espace financier…</div>;
  if (!ws.activeCompany) return <div className="p-7"><div className="rounded-2xl border border-[#E6EAF0] bg-white p-7"><h1 className="text-2xl font-bold text-[#0A1628]">Bienvenue dans FISFIN</h1><p className="mt-2 text-sm text-[#6B778C]">Sélectionnez ou créez une entreprise pour consulter son tableau de bord.</p><Button asChild className="mt-5 bg-[#0F2A52]"><Link to="/entreprises">Mes entreprises</Link></Button></div></div>;

  return (
    <div className="fisfin-executive-dashboard min-h-screen bg-[#F4F6F9] p-5 sm:p-7">
      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="border-0 p-0" aria-describedby={undefined}>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-full flex-col bg-[#0A1628] p-5 text-white">
            <div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#1E5AA8] text-xl font-extrabold">F</span><b className="text-xl tracking-[1px]">FISFIN</b></div>
            <nav className="mt-8 flex-1 space-y-1">
              <Link onClick={() => setMobileMenuOpen(false)} to="/tableau-de-bord" className="block rounded-[10px] bg-[#14315E] px-4 py-3 text-sm font-bold">Tableau de bord</Link>
              <Link onClick={() => setMobileMenuOpen(false)} to="/analyse-financiere" className="block rounded-[10px] px-4 py-3 text-sm text-[#A8B3C5]">Analyse</Link>
              <Link onClick={() => setMobileMenuOpen(false)} to="/rapports" className="block rounded-[10px] px-4 py-3 text-sm text-[#A8B3C5]">Rapports</Link>
              <Link onClick={() => setMobileMenuOpen(false)} to="/imports" className="block rounded-[10px] px-4 py-3 text-sm text-[#A8B3C5]">Import</Link>
              <Link onClick={() => setMobileMenuOpen(false)} to="/profil" className="block rounded-[10px] px-4 py-3 text-sm text-[#A8B3C5]">Paramètres</Link>
            </nav>
          </div>
        </SheetContent>
      </Sheet>

      <div className="mx-auto flex max-w-[1440px] flex-col gap-5">
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-start gap-3">
            <button type="button" onClick={() => setMobileMenuOpen(true)} className="mt-1 rounded-lg border border-[#D9E0EA] bg-white p-2 text-[#0F2A52] lg:hidden" aria-label="Ouvrir le menu"><Menu className="h-4 w-4" /></button>
            <div className="min-w-0">
              <h1 className="text-[26px] font-bold leading-tight text-[#0A1628]">Tableau de bord</h1>
              <p className="mt-1 text-[13px] text-[#6B778C]">{companyName} · Situation au {periodLabel}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 pl-11 sm:pl-0">
            <Button type="button" onClick={() => window.print()} variant="outline" className="h-[42px] rounded-[10px] border-[#D9E0EA] bg-white px-[18px] text-sm font-bold text-[#0F2A52] hover:bg-[#F4F6F9]"><Download className="mr-2 h-4 w-4" />Exporter PDF</Button>
            <Button asChild className="h-[42px] rounded-[10px] bg-[#0F2A52] px-[18px] text-sm font-bold text-white hover:bg-[#14315E]"><Link to="/imports"><Plus className="mr-2 h-4 w-4" />Importer un fichier</Link></Button>
          </div>
        </header>

        <section className="flex flex-col gap-7 rounded-2xl bg-[#0F2A52] px-6 py-7 text-white lg:flex-row lg:items-center lg:px-7">
          <div className="min-w-0 lg:w-[55%]">
            <p className="text-[11px] font-bold uppercase tracking-[1.5px] text-[#8FB3DE]">SITUATION FINANCIÈRE</p>
            <h2 className="mt-2 text-[26px] font-bold leading-tight">{net !== null && net > 0 ? "Situation bénéficiaire" : net === null ? "Situation financière" : "Situation déficitaire"}</h2>
            <p className="mt-1 max-w-[600px] text-sm leading-6 text-[#C7D2E4]">
              {net === null || netCash === null
                ? "Les données disponibles ne permettent pas encore de conclure sur la situation financière."
                : net > 0 && netCash > 0
                  ? `L'activité dégage un résultat positif et la trésorerie nette est positive au ${periodLabel}.`
                  : "La situation financière nécessite une lecture complémentaire des indicateurs disponibles."}
            </p>
          </div>
          <div className="grid flex-1 grid-cols-1 divide-y divide-white/20 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {[
              { label: "Trésorerie nette", value: money(netCash) },
              { label: "Liquidité générale", value: liquidity === null ? "Non disponible" : `${liquidity.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} x` },
              { label: "Résultat net", value: money(net) },
            ].map((item) => <div key={item.label} className="px-0 py-4 first:pt-0 sm:px-5 sm:py-2 sm:first:pl-5">
              <p className="text-xs text-[#8FB3DE]">{item.label}</p><p className="mt-2 break-words text-xl font-bold text-white">{item.value}</p>
            </div>)}
          </div>
        </section>

        {loading ? <div className="rounded-2xl border border-[#E6EAF0] bg-white p-6 text-sm text-[#6B778C]">Lecture des données financières…</div>
          : loadError ? <div role="alert" className="rounded-2xl border border-[#E6EAF0] bg-white p-6 text-sm text-[#6B778C]">{loadError}</div>
          : <section aria-label="Indicateurs clés" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {kpis.map((kpi) => <article key={kpi.label} className="min-h-[150px] rounded-2xl border border-[#E6EAF0] bg-white p-5 shadow-[0_1px_3px_rgba(10,22,40,0.06)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] text-[#6B778C]">{kpi.label}</span><Badge tone={kpi.tone}>{kpi.status}</Badge>
              </div>
              <p className="mt-[14px] flex flex-wrap items-baseline gap-x-1.5 text-[27px] font-bold leading-tight tabular-nums text-[#0A1628]">
                {kpi.value === null ? <span className="text-base font-normal text-[#6B778C]">Non disponible</span> : <><span>{amount(kpi.value)}</span><span className="text-sm font-normal text-[#6B778C]">FCFA</span></>}
              </p>
              <p className="mt-2 text-xs leading-5 text-[#6B778C]">{kpi.note}</p>
            </article>)}
          </section>}

        <section className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <article className="min-h-[360px] rounded-2xl border border-[#E6EAF0] bg-white p-[22px] shadow-[0_1px_3px_rgba(10,22,40,0.06)]">
            <h2 className="text-base font-bold text-[#0A1628]">Évolution du chiffre d'affaires</h2>
            <p className="mt-1 text-xs text-[#6B778C]">Historique mensuel disponible</p>
            <div className="mt-5 flex h-[240px] flex-col">
              {validChartPoints.length < 2 ? <div className="flex flex-1 flex-col items-center justify-center text-center">
                <ChartNoAxesColumnIncreasing className="mb-3 h-7 w-7 text-[#A8B3C5]" strokeWidth={1.5} />
                <p className="text-sm text-[#6B778C]">Historique insuffisant pour afficher une évolution</p>
              </div> : <div className="relative flex min-h-0 flex-1 flex-col">
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                  {[0, 1, 2, 3].map((line) => <div key={line} className="border-t border-[#EEF1F6]" />)}
                </div>
                <div className="relative z-[1] flex min-h-0 flex-1 items-end justify-around gap-2 px-2">
                  {chartPoints.map((point, index) => {
                    const value = point.revenue;
                    const height = value === null || chartMax <= 0 ? 0 : Math.max(2, value / chartMax * 100);
                    return <div key={point.periodEnd + "-" + index} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                      <div className="flex h-full w-full items-end justify-center">
                        {value !== null && <div title={`${point.label} : ${amount(value)} FCFA`} className={`w-full max-w-[36px] rounded-t-[6px] ${index === chartPoints.length - 1 ? "bg-[#0F2A52]" : "bg-[#5B9BD5]"}`} style={{ height: `${height}%` }} />}
                      </div>
                      <span className="mt-2 whitespace-nowrap text-[11px] text-[#6B778C]">{point.label}</span>
                    </div>;
                  })}
                </div>
              </div>}
            </div>
          </article>

          <article className="min-h-[360px] rounded-2xl border border-[#E6EAF0] bg-white p-[22px] shadow-[0_1px_3px_rgba(10,22,40,0.06)]">
            <h2 className="text-base font-bold text-[#0A1628]">Équilibre financier</h2>
            <p className="mt-1 text-xs text-[#6B778C]">FRNG, BFR et trésorerie</p>
            <div className="mt-3 divide-y divide-[#EEF1F6]">
              <div className="flex min-h-[64px] items-center justify-between gap-3 py-4">
                <span className="text-sm text-[#4A5568]">FRNG</span><span className="text-sm text-[#6B778C]">{money(frng)}</span>
              </div>
              <div className="flex min-h-[64px] items-center justify-between gap-3 py-4">
                <span className="text-sm text-[#4A5568]">BFR</span>
                <div className="flex flex-wrap items-center justify-end gap-2"><span className="text-base font-bold tabular-nums text-[#0A1628]">{money(bfr)}</span>{bfr !== null && <Badge tone="orange">À vérifier</Badge>}</div>
              </div>
              <div className="flex min-h-[64px] items-center justify-between gap-3 py-4">
                <span className="text-sm text-[#4A5568]">Trésorerie nette</span>
                <div className="flex flex-wrap items-center justify-end gap-2"><span className="text-base font-bold tabular-nums text-[#0A1628]">{money(netCash)}</span>{netCash !== null && <Badge tone="orange">À vérifier</Badge>}</div>
              </div>
            </div>
            <div className="mt-3 rounded-[10px] bg-[#F4F6F9] p-3 text-center text-[13px] text-[#6B778C]">FRNG - BFR = Trésorerie nette</div>
            {frng === null && <p className="mt-2 text-xs text-[#B45309]">Équilibre non concluant sans le FRNG.</p>}
          </article>
        </section>

        <section className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
          <article className="rounded-2xl border border-[#E6EAF0] bg-white p-[22px] shadow-[0_1px_3px_rgba(10,22,40,0.06)]">
            <h2 className="text-base font-bold text-[#0A1628]">Lecture du dirigeant</h2>
            <div className="mt-[18px] flex flex-col gap-4">
              {narrative.map((item) => <div key={item.title} className="flex items-start gap-3">
                <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full bg-[#1E5AA8]" />
                <p className="text-[13px] leading-5 text-[#4A5568]"><strong className="text-sm font-bold text-[#0A1628]">{item.title} :</strong> {item.text}</p>
              </div>)}
            </div>
          </article>

          <article className="rounded-2xl border border-[#E6EAF0] bg-white p-[22px] shadow-[0_1px_3px_rgba(10,22,40,0.06)]">
            <h2 className="text-base font-bold text-[#0A1628]">Points d'attention</h2>
            {attentionItems.length > 0 ? <div className="mt-[18px] flex flex-col gap-4">
              {attentionItems.map((item) => <div key={item} className="flex items-start gap-3">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" strokeWidth={1.8} />
                <p className="text-[13px] leading-5 text-[#4A5568]">{item}</p>
              </div>)}
            </div> : <div className="mt-[18px] flex items-center gap-3"><CircleCheck className="h-4 w-4 text-[#16A34A]" /><p className="text-[13px] text-[#4A5568]">Aucun signal prioritaire détecté.</p></div>}
          </article>
        </section>
      </div>
      <style>{`
        .fisfin-executive-dashboard { color: #0A1628; font-family: Inter, system-ui, sans-serif; }
        @media (max-width: 1099px) {
          .fisfin-executive-dashboard > div > section:first-of-type { grid-template-columns: minmax(0, 1fr) !important; }
          .fisfin-executive-dashboard > div > section:nth-of-type(2) { grid-template-columns: minmax(0, 1fr) !important; }
        }
        @media print {
          @page { size: A4 landscape; margin: 12mm; }
          body { background: #F4F6F9 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .fisfin-sidebar-rail, .fisfin-topbar, button, a[href="/imports"] { display: none !important; }
          .fisfin-executive-dashboard { min-height: 0 !important; padding: 0 !important; }
          .fisfin-executive-dashboard > div { max-width: none !important; }
          article { break-inside: avoid; }
        }
      `}</style>
    </div>
  );
}
