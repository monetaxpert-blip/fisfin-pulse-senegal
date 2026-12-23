import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Download, Plus, Menu, TrendingUp } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { supabase } from "@/integrations/supabase/client";
import { buildDashboardSummary, type DashboardImportRow } from "@/lib/accounting/dashboard-metrics";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useState as useReactState } from "react";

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

function Dashboard() {
  const ws = useWorkspace();
  const [imports, setImports] = useState<DashboardImportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useReactState(false);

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
  const vars = snapshot?.variables ?? {};
  const inds = snapshot?.indicators;
  const revenue = typeof vars.V310 === "number" ? vars.V310 : null;
  const ebe = typeof vars.V323 === "number" ? vars.V323 : null;
  const net = typeof vars.V342 === "number" ? vars.V342 : null;
  const netCash = inds?.IND017?.status === "calcule" || inds?.IND017?.status === "a_verifier"
    ? (typeof inds.IND017.value === "number" ? inds.IND017.value : null) : null;
  const liquidity = inds?.IND018?.status === "calcule" ? (typeof inds.IND018.value === "number" ? inds.IND018.value : null) : null;
  const latest = summary.latestFinancialImport;
  const periodDate = latest?.period_end ?? null;
  const periodLabel = dateFr(periodDate);
  const companyName = ws.activeCompany?.name ?? "Entreprise non sélectionnée";
  const companyMatches = companyName.toLocaleUpperCase("fr-FR") === "SEN DISTRIBUTION SARL";
  const positive = net !== null && net > 0;
  const marginEbe = percent(ebe, revenue);
  const marginNet = percent(net, revenue);

  const kpis = [
    { label: "Chiffre d'affaires", value: revenue, note: periodDate ? `Période arrêtée au ${periodLabel}` : "Période non disponible", status: revenue === null ? "Non disponible" : "Calculé", badge: "blue" as const },
    { label: "EBE", value: ebe, note: marginEbe === null ? "Marge EBE : Non disponible" : `Marge EBE : ${marginEbe}% du CA`, status: ebe === null ? "Non disponible" : "Calculé", badge: "blue" as const },
    { label: "Résultat net", value: net, note: marginNet === null ? "Marge nette : Non disponible" : `Marge nette : ${marginNet}% du CA`, status: net === null ? "Non disponible" : "Calculé", badge: "blue" as const },
    { label: "Trésorerie nette", value: netCash, note: netCash === null ? "Non disponible" : "À confirmer avec les relevés bancaires", status: netCash === null ? "Non disponible" : "À vérifier", badge: netCash === null ? "gray" as const : "orange" as const },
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
            <nav className="mt-8 flex-1 space-y-2">
              <Link onClick={() => setMobileMenuOpen(false)} to="/tableau-de-bord" className="block rounded-[10px] bg-[#14315E] px-4 py-3 text-sm font-bold">Tableau de bord</Link>
              <Link onClick={() => setMobileMenuOpen(false)} to="/analyse-financiere" className="block rounded-[10px] px-4 py-3 text-sm text-[#A8B3C5]">Indicateurs / Analyse</Link>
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
            <h2 className="mt-2 text-[26px] font-bold leading-tight">{positive ? "Situation bénéficiaire" : net === null ? "Situation financière" : "Situation déficitaire"}</h2>
            <p className="mt-1 max-w-[600px] text-sm leading-6 text-[#C7D2E4]">
              {net === null || netCash === null
                ? "Les données disponibles ne permettent pas encore de conclure sur la situation financière."
                : positive && netCash > 0
                  ? `L'activité dégage un résultat positif et la trésorerie nette est positive au ${periodLabel}.`
                  : "La situation financière nécessite une lecture complémentaire des indicateurs disponibles."}
            </p>
          </div>
          <div className="grid flex-1 grid-cols-1 divide-y divide-white/20 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {[
              { label: "Trésorerie nette", value: netCash === null ? "Non disponible" : `${amount(netCash)} FCFA` },
              { label: "Liquidité générale", value: liquidity === null ? "Non disponible" : `${liquidity.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} x` },
              { label: "Résultat net", value: net === null ? "Non disponible" : `${amount(net)} FCFA` },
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
                <span className="text-[13px] text-[#6B778C]">{kpi.label}</span>
                <span className={`rounded-full px-[10px] py-1 text-[11px] font-bold ${kpi.badge === "blue" ? "bg-[#EAF1FA] text-[#1E5AA8]" : kpi.badge === "orange" ? "bg-[#FEF3E2] text-[#B45309]" : "bg-[#F4F6F9] text-[#6B778C]"}`}>{kpi.status}</span>
              </div>
              <p className="mt-[14px] flex flex-wrap items-baseline gap-x-1.5 text-[27px] font-bold leading-tight tabular-nums text-[#0A1628]">
                {kpi.value === null ? <span className="text-base font-normal text-[#6B778C]">Non disponible</span> : <><span>{amount(kpi.value)}</span><span className="text-sm font-normal text-[#6B778C]">FCFA</span></>}
              </p>
              <p className="mt-2 text-xs leading-5 text-[#6B778C]">{kpi.note}</p>
            </article>)}
          </section>}
        {!companyMatches && <p className="sr-only">Entreprise active : {companyName}</p>}
      </div>
      <style>{`
        .fisfin-executive-dashboard { color: #0A1628; font-family: Inter, system-ui, sans-serif; }
        @media print {
          @page { size: A4 landscape; margin: 12mm; }
          body { background: #F4F6F9 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .fisfin-sidebar-rail, .fisfin-topbar, button, a[href="/imports"] { display: none !important; }
          .fisfin-executive-dashboard { min-height: 0 !important; padding: 0 !important; }
        }
      `}</style>
    </div>
  );
}
