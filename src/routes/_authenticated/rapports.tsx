import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, CalendarDays, Download, FileText, RefreshCw, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "@/lib/workspace";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { FINANCIAL_ENGINE_VERSION, getFinancialIndicatorName, type FinancialIndicatorSet, type IndicatorId } from "@/lib/accounting/financial-engine";
import { severityLabel, financialStatusLabel } from "@/lib/accounting/dashboard-metrics";
import { recalculateFinancialImport } from "@/lib/accounting/financial-import-recalculation";

export const Route = createFileRoute("/_authenticated/rapports")({
  head: () => ({ meta: [{ title: "Rapports financiers | FISFIN" }, { name: "description", content: "Générez un rapport financier professionnel à partir de votre dernière balance mensuelle validée." }] }),
  component: FinancialReportsPage,
});

interface ReportSnapshot {
  engineVersion: string;
  ready: boolean;
  variables: Record<string, number>;
  indicators: FinancialIndicatorSet;
  alerts: Array<{ id: string; name: string; severity: string; message: string; recommendation?: string }>;
  diagnostics: Array<{ id: string; name: string; severity: string; message: string; recommendation?: string }>;
  controls: Array<{ id: string; name: string; severity: string; status: string; message: string }>;
  issues: string[];
}

interface ReportImport {
  id: string;
  file_name: string;
  version: number;
  period_start: string;
  period_end: string;
  validated_at: string | null;
  status: "valide" | "analyse";
  is_reference: boolean;
  summary: Record<string, unknown> | null;
  column_mapping: Record<string, unknown> | null;
  excluded_rows: unknown;
}

function readReportSnapshot(summary: unknown): ReportSnapshot | null {
  if (!summary || typeof summary !== "object") return null;
  const value = (summary as Record<string, unknown>).financialSnapshot;
  if (!value || typeof value !== "object") return null;
  const snapshot = value as ReportSnapshot;
  if (snapshot.engineVersion !== FINANCIAL_ENGINE_VERSION || !snapshot.variables || !snapshot.indicators ||
      !Array.isArray(snapshot.alerts) || !Array.isArray(snapshot.diagnostics) || !Array.isArray(snapshot.controls) ||
      !Array.isArray(snapshot.issues) || typeof snapshot.ready !== "boolean") return null;
  return snapshot;
}

function money(value: number | null | undefined, currency: string) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Non disponible";
  return value.toLocaleString("fr-FR", { maximumFractionDigits: 0 }) + " " + currency;
}

function indicatorValue(value: number | string | null, unit: string, currency: string) {
  if (value === null || value === undefined) return "Non disponible";
  if (typeof value !== "number") return value;
  const formatted = value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  if (unit === "FCFA") return formatted + " " + currency;
  if (unit === "%") return formatted + " %";
  if (unit === "x") return formatted + " x";
  if (unit === "jours") return formatted + " jours";
  if (unit === "années") return formatted + " ans";
  return formatted;
}

function dateLabel(value: string | null | undefined) {
  if (!value) return "Date non disponible";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("fr-FR");
}

function FinancialReportsPage() {
  const ws = useWorkspace();
  const [imports, setImports] = useState<ReportImport[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<ReportSnapshot | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const currency = ws.activeCompany?.currency === "XOF" ? "FCFA" : ws.activeCompany?.currency ?? "FCFA";

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      setImports([]);
      setSelectedId("");
      if (!ws.activeCompany?.id || !ws.activeFiscalYear?.id) {
        setLoading(false);
        return;
      }
      const { data, error: queryError } = await supabase
        .from("balance_imports")
        .select("id, file_name, version, period_start, period_end, validated_at, status, is_reference, summary, column_mapping, excluded_rows")
        .eq("company_id", ws.activeCompany.id)
        .eq("balance_type", "mensuelle")
        .eq("amount_basis", "periodique")
        .in("status", ["valide", "analyse"])
        .gte("period_start", ws.activeFiscalYear.start_date)
        .lte("period_end", ws.activeFiscalYear.end_date)
        .order("period_end", { ascending: false })
        .limit(24);
      if (!active) return;
      if (queryError) {
        setError(queryError.message);
        setLoading(false);
        return;
      }
      // Les versions en analyse sont proposées uniquement comme prévisualisations.
      const rows = ((data ?? []) as unknown as ReportImport[])
        .filter((item) => item.status === "analyse" || item.is_reference)
        .sort((a, b) => b.period_end.localeCompare(a.period_end));
      setImports(rows);
      setSelectedId(rows[0]?.id ?? "");
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id, reload]);

  const selectedImport = useMemo(() => imports.find((item) => item.id === selectedId) ?? null, [imports, selectedId]);

  useEffect(() => {
    let active = true;
    setSnapshot(null);
    setError(null);
    if (!selectedImport) {
      setSnapshotLoading(false);
      return () => { active = false; };
    }
    setSnapshotLoading(true);
    void recalculateFinancialImport(selectedImport).then((result) => {
      if (active) setSnapshot(result);
    }).catch((calculationError: unknown) => {
      if (active) setError(calculationError instanceof Error ? calculationError.message : "Le recalcul financier a échoué.");
    }).finally(() => {
      if (active) setSnapshotLoading(false);
    });
    return () => { active = false; };
  }, [selectedImport]);
  const alerts = useMemo(() => [
    ...(snapshot?.diagnostics ?? []).map((item) => ({ ...item, kind: "Diagnostic" })),
    ...(snapshot?.alerts ?? []).map((item) => ({ ...item, kind: "Alerte" })),
  ].sort((a, b) => ({ critique: 0, attention: 1, info: 2 }[a.severity as "critique" | "attention" | "info"] ?? 3) -
    ({ critique: 0, attention: 1, info: 2 }[b.severity as "critique" | "attention" | "info"] ?? 3)), [snapshot]);

  const keyMetrics = [
    { label: "Chiffre d’affaires", value: snapshot?.variables.V310, description: "Volume d’activité de la période." },
    { label: "Excédent brut d’exploitation", value: snapshot?.variables.V323, description: "Performance opérationnelle." },
    { label: "Résultat net", value: snapshot?.variables.V342, description: "Résultat après charges et produits." },
    { label: "Capacité d’autofinancement", value: snapshot?.variables.V401, description: "Ressources internes générées." },
  ];
  const structureMetrics: IndicatorId[] = ["IND013", "IND016", "IND017", "IND018"];
  const canExport = !!snapshot && !!selectedImport && Object.keys(snapshot.variables ?? {}).length > 0;
  const officialReport = !!snapshot?.ready && selectedImport?.status === "valide" && selectedImport.is_reference;

  if (ws.loading || loading) return <div className="space-y-4"><PageHeader title="Rapports" subtitle="Préparation de votre rapport financier…" /><Panel><p className="text-sm text-muted-foreground">Lecture des dernières balances mensuelles validées.</p></Panel></div>;
  if (!ws.activeCompany || !ws.activeFiscalYear) return <div className="space-y-4"><PageHeader title="Rapports" subtitle="Entreprise ou exercice non sélectionné." /><Panel><p className="text-sm text-muted-foreground">Sélectionnez une entreprise et un exercice pour générer un rapport.</p></Panel></div>;

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <PageHeader title="Rapports financiers" subtitle="Présentez la situation financière de votre entreprise avec un document clair, prêt à être partagé." />
      </div>

      <section className="print:hidden flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1">
          <label htmlFor="report-period" className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy"><CalendarDays className="h-4 w-4" />Période du rapport</label>
          <select id="report-period" value={selectedId} onChange={(event) => setSelectedId(event.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm sm:max-w-xl" disabled={imports.length === 0}>
            {imports.map((item) => <option key={item.id} value={item.id}>{dateLabel(item.period_start)} au {dateLabel(item.period_end)} · {item.file_name} · V{item.version}{item.status === "analyse" ? " · Prévisualisation" : ""}</option>)}
          </select>
          <p className="mt-2 text-xs text-muted-foreground">Les versions validées sont officielles. Les balances au statut « analyse » sont affichées uniquement comme prévisualisations non définitives.</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}><RefreshCw className="mr-2 h-4 w-4" />Actualiser</Button>
          <Button type="button" variant="brand" disabled={!canExport || snapshotLoading} onClick={() => window.print()}><Download className="mr-2 h-4 w-4" />{officialReport ? "Exporter en PDF" : "Exporter l’aperçu PDF"}</Button>
        </div>
      </section>

      {error && <Panel><p className="text-sm text-destructive">{error}</p></Panel>}

      {imports.length === 0 && !error && (
        <Panel>
          <div className="mx-auto max-w-xl py-8 text-center">
            <FileText className="mx-auto h-10 w-10 text-muted-foreground" />
            <h2 className="mt-4 text-lg font-semibold text-navy">Aucune balance mensuelle disponible</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Aucune balance mensuelle n’a été trouvée pour cet exercice. Importez une balance, contrôlez-la puis validez-la. Une balance au statut « analyse » apparaîtra ici comme prévisualisation, sans être présentée comme une référence officielle.</p>
            <Button asChild variant="brand" className="mt-5"><Link to="/imports"><Upload className="mr-2 h-4 w-4" />Importer une balance</Link></Button>
          </div>
        </Panel>
      )}

      {snapshotLoading && selectedImport && <Panel><p className="text-sm text-muted-foreground">Recalcul des indicateurs avec le moteur financier FISFIN {FINANCIAL_ENGINE_VERSION} à partir des lignes enregistrées…</p></Panel>}\n\n      {selectedImport && !snapshot && !snapshotLoading && (
        <Panel><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 text-amber-600" /><div><h2 className="font-semibold text-navy">Rapport indisponible pour cette version</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">La synthèse financière enregistrée n’est pas compatible avec la version actuelle du moteur. Actualisez l’analyse de la balance dans la page Analyse avant de générer le rapport.</p><Button asChild variant="outline" className="mt-3"><Link to="/analyse-financiere">Ouvrir l’analyse</Link></Button></div></div></Panel>
      )}

      {selectedImport && snapshot && !officialReport && (
        <Panel><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 text-amber-600" /><div><h2 className="font-semibold text-navy">{selectedImport.status === "analyse" ? "Aperçu non officiel" : "Rapport définitif indisponible"}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{selectedImport.status === "analyse" ? "Cette balance est encore au statut analyse. Le document peut servir à vérifier les résultats, mais il ne constitue pas un rapport officiel." : "La balance validée ne satisfait pas encore tous les contrôles de complétude. Le document restera un aperçu tant que les points signalés ne sont pas résolus."}</p><ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">{snapshot.issues.slice(0, 5).map((issue, index) => <li key={index}>{issue}</li>)}</ul><Button asChild variant="outline" className="mt-3"><Link to="/analyse-financiere">Consulter l’analyse</Link></Button></div></div></Panel>
      )}

      {canExport && selectedImport && snapshot && (
        <article id="fisfin-report" className="fisfin-print-report space-y-6 rounded-xl border bg-white p-5 text-[#10233F] shadow-sm sm:p-8">
          <header className="flex flex-col justify-between gap-5 border-b border-slate-200 pb-5 sm:flex-row sm:items-start">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#4776A8]">FISFIN · Finance et suivi financier</p>
              <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">Rapport financier</h1>
              <p className="mt-2 text-sm text-slate-500">{ws.activeCompany.name} · Exercice {ws.activeFiscalYear.label}</p>
            </div>
            <div className="rounded-lg bg-[#F1F5FA] px-4 py-3 text-sm sm:min-w-48">
              <p className="text-xs text-slate-500">Période analysée</p>
              <p className="mt-1 font-semibold">{dateLabel(selectedImport.period_start)} au {dateLabel(selectedImport.period_end)}</p>
              <p className="mt-2 text-xs text-slate-500">Édité le {new Date().toLocaleDateString("fr-FR")}</p>
            </div>
          </header>

          <section>
            <h2 className="text-base font-bold">1. Synthèse de la période</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">Ce document présente les indicateurs recalculés à partir des lignes de la balance avec le moteur FISFIN {snapshot.engineVersion}. Les valeurs indisponibles ne sont ni estimées ni remplacées par zéro.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {keyMetrics.map((metric) => <div key={metric.label} className="rounded-lg border border-slate-200 p-4"><p className="text-xs font-semibold text-slate-500">{metric.label}</p><p className="mt-2 break-words text-xl font-bold tabular-nums">{money(metric.value, currency)}</p><p className="mt-2 text-xs text-slate-500">{metric.description}</p></div>)}
            </div>
          </section>

          <section>
            <h2 className="text-base font-bold">2. Équilibre financier</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {structureMetrics.map((id) => {
                const item = snapshot.indicators[id];
                return <div key={id} className="rounded-lg border border-slate-200 p-4"><p className="text-xs font-semibold text-slate-500">{getFinancialIndicatorName(id)}</p><p className="mt-2 text-lg font-bold tabular-nums">{indicatorValue(item?.value ?? null, item?.unit ?? "FCFA", currency)}</p><p className="mt-2 text-xs text-slate-500">{financialStatusLabel(item?.status)}</p></div>;
              })}
            </div>
          </section>

          <section>
            <h2 className="text-base font-bold">3. Points d’attention</h2>
            {alerts.length > 0 ? <div className="mt-3 space-y-3">{alerts.slice(0, 8).map((item) => <div key={item.kind + item.id} className="border-l-2 border-[#D69B35] pl-3"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold">{item.name}</p><span className="text-xs text-slate-500">{item.kind} · {severityLabel(item.severity)}</span></div><p className="mt-1 text-sm leading-6 text-slate-600">{item.message}</p>{item.recommendation && <p className="mt-1 text-sm text-slate-700"><strong>À envisager :</strong> {item.recommendation}</p>}</div>)}</div> : <p className="mt-3 text-sm text-slate-600">Aucun point d’attention prioritaire n’a été remonté par les règles de contrôle disponibles.</p>}
          </section>

          <section>
            <h2 className="text-base font-bold">4. Traçabilité des données</h2>
            <div className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2">
              <p><span className="text-slate-500">Entreprise :</span> <strong>{ws.activeCompany.name}</strong></p>
              <p><span className="text-slate-500">Exercice :</span> <strong>{ws.activeFiscalYear.label}</strong></p>
              <p><span className="text-slate-500">Fichier source :</span> <strong className="break-all">{selectedImport.file_name}</strong></p>
              <p><span className="text-slate-500">Version de balance :</span> <strong>{selectedImport.version}</strong></p>
              <p><span className="text-slate-500">Statut :</span> <strong>{officialReport ? "Référence validée" : "Prévisualisation non officielle"}</strong></p><p><span className="text-slate-500">Validation :</span> <strong>{selectedImport.status === "valide" ? dateLabel(selectedImport.validated_at) : "Non validée"}</strong></p>
              <p><span className="text-slate-500">Moteur financier :</span> <strong>{snapshot.engineVersion}</strong></p>
            </div>
          </section>

          <footer className="border-t border-slate-200 pt-4 text-xs leading-5 text-slate-500">
            {officialReport ? "Document généré par FISFIN à partir d’une balance mensuelle de référence validée." : "APERÇU NON OFFICIEL : cette balance n’est pas validée ou son analyse est incomplète. Ce document ne doit pas être présenté comme un rapport financier définitif."} Il constitue un support de pilotage et ne remplace pas les états financiers officiels. Les conclusions sont limitées aux données disponibles et aux contrôles documentés.
          </footer>
        </article>
      )}

      <style>{`
        @page { size: A4; margin: 14mm; }
        @media print {
          html, body { background: #fff !important; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .fisfin-main { padding: 0 !important; }
          .fisfin-print-report { border: 0 !important; border-radius: 0 !important; box-shadow: none !important; padding: 0 !important; }
          .fisfin-print-report section { break-inside: avoid; }
        }
      `}</style>
    </div>
  );
}
