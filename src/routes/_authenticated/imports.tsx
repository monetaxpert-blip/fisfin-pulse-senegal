import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, type ChangeEvent } from "react";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/lib/workspace";
import { validateBalanceControls } from "@/lib/accounting/balance-validation";
import { aggregateMappedBalanceLines, deriveFinancialVariables, suggestSyscohadaVariable, SYSCOHADA_VARIABLES } from "@/lib/accounting/syscohada-mapping";
import { calculateFinancialIndicators } from "@/lib/accounting/financial-engine";
import { evaluateFinancialAlerts } from "@/lib/accounting/financial-insights";
import { evaluateFinancialControls } from "@/lib/accounting/financial-controls";
import {
  inspectBalanceWorkbook,
  parseBalanceWorksheet,
  MAX_BALANCE_FILE_BYTES,
  type BalanceColumn,
  type BalanceColumnMapping,
  type ParseBalanceResult,
  type WorkbookInspection,
} from "@/lib/accounting/balance-workbook";

export const Route = createFileRoute("/_authenticated/imports")({
  head: () => ({ meta: [{ title: "Importer une balance | FISFIN" }, { name: "description", content: "Préparez et contrôlez une balance comptable Excel avant son intégration." }] }),
  component: BalanceImportPage,
});

const fields: { key: BalanceColumn; label: string; required?: boolean; aliases: RegExp }[] = [
  { key: "account_number", label: "Numéro de compte", required: true, aliases: /compte|account|numero|n°/i },
  { key: "account_label", label: "Intitulé du compte", aliases: /libell|intitul|designation|description/i },
  { key: "opening_debit", label: "Débit ouverture", aliases: /ouv.*deb|deb.*ouv/i },
  { key: "opening_credit", label: "Crédit ouverture", aliases: /ouv.*cred|cred.*ouv/i },
  { key: "period_debit", label: "Débit période", aliases: /deb.*peri|mouvement.*deb|debit/i },
  { key: "period_credit", label: "Crédit période", aliases: /cred.*peri|mouvement.*cred|credit/i },
  { key: "closing_debit", label: "Débit clôture", aliases: /clot.*deb|solde.*deb|deb.*clot/i },
  { key: "closing_credit", label: "Crédit clôture", aliases: /clot.*cred|solde.*cred|cred.*clot/i },
];

function guessMapping(headers: string[]): BalanceColumnMapping {
  const mapping: BalanceColumnMapping = {};
  for (const field of fields) {
    const index = headers.findIndex((header) => field.aliases.test(header.normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
    if (index >= 0) mapping[field.key] = index;
  }
  return mapping;
}

function BalanceImportPage() {
  const ws = useWorkspace();
  const [fileName, setFileName] = useState("");
  const [fileBuffer, setFileBuffer] = useState<ArrayBuffer | null>(null);
  const [inspection, setInspection] = useState<WorkbookInspection | null>(null);
  const [sheetName, setSheetName] = useState("");
  const [headerRow, setHeaderRow] = useState(0);
  const [mapping, setMapping] = useState<BalanceColumnMapping>({});
  const [result, setResult] = useState<ParseBalanceResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [assignments, setAssignments] = useState<Record<number, string>>({});
  const [excludedRows, setExcludedRows] = useState<number[]>([]);
  const [periodType, setPeriodType] = useState<"annuelle" | "cumulee" | "periodique">("annuelle");
  const [periodMonths, setPeriodMonths] = useState(12);
  const [mappingPage, setMappingPage] = useState(0);
  const [analysisConfirmed, setAnalysisConfirmed] = useState(false);

  const sheet = useMemo(() => inspection?.sheets.find((item) => item.name === sheetName) ?? null, [inspection, sheetName]);
  const aggregation = useMemo(() => result ? aggregateMappedBalanceLines(result.lines, {
    mapping,
    assignments,
    excludedSourceRows: excludedRows,
    periodType,
    periodMonths: periodType === "cumulee" ? periodMonths : undefined,
    hasBlockingIssues: result.issues.some((issue) => issue.severity === "bloquant"),
  }) : null, [result, mapping, assignments, excludedRows, periodType, periodMonths]);
  const derivedVariables = useMemo(() => aggregation?.readyToCalculate ? deriveFinancialVariables(aggregation.variables) : null, [aggregation]);
  const financialPeriod = useMemo(() => derivedVariables && aggregation ? {
    variables: derivedVariables.variables,
    durationMonths: aggregation.durationMonths ?? undefined,
    tftProvided: false,
  } : null, [derivedVariables, aggregation]);
  const indicators = useMemo(() => financialPeriod ? calculateFinancialIndicators(financialPeriod) : null, [financialPeriod]);
  const financialControls = useMemo(() => financialPeriod && indicators ? evaluateFinancialControls(financialPeriod, indicators) : [], [financialPeriod, indicators]);
  const financialAlerts = useMemo(() => financialPeriod && indicators ? evaluateFinancialAlerts(financialPeriod, undefined, indicators, []) : [], [financialPeriod, indicators]);
  const mappingPageSize = 50;
  const mappingPageCount = Math.max(1, Math.ceil((result?.lines.length ?? 0) / mappingPageSize));
  const mappingPageLines = result?.lines.slice(mappingPage * mappingPageSize, (mappingPage + 1) * mappingPageSize) ?? [];
  const mappableVariables = SYSCOHADA_VARIABLES.filter((item) => item.statement !== "TFT");
  const headers = useMemo(() => {
    if (!sheet || !sheet.preview[headerRow]) return [];
    return sheet.preview[headerRow].map((value) => String(value ?? ""));
  }, [sheet, headerRow]);

  async function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setResult(null);
    setAssignments({});
    setExcludedRows([]);
    setAnalysisConfirmed(false);
    setMappingPage(0);
    setInspection(null);
    setFileBuffer(null);
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      toast.error("Format non accepté. Sélectionnez un fichier Excel .xlsx.");
      event.target.value = "";
      return;
    }
    if (file.size === 0 || file.size > MAX_BALANCE_FILE_BYTES) {
      toast.error("Le fichier doit peser entre 1 octet et 10 Mo.");
      event.target.value = "";
      return;
    }
    setBusy(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = inspectBalanceWorkbook(buffer);
      setFileName(file.name);
      setFileBuffer(buffer);
      setInspection(workbook);
      const firstSheet = workbook.sheets[0];
      setSheetName(firstSheet?.name ?? "");
      setHeaderRow(0);
      setMapping(guessMapping(firstSheet?.preview[0]?.map((value) => String(value ?? "")) ?? []));
      toast.success("Classeur chargé. Vérifiez la feuille et les colonnes avant l'analyse.");
    } catch (error) {
      toast.error((error as Error).message || "Impossible de lire le fichier.");
      event.target.value = "";
    } finally {
      setBusy(false);
    }
  }

  function changeSheet(name: string) {
    setSheetName(name);
    setHeaderRow(0);
    const nextSheet = inspection?.sheets.find((item) => item.name === name);
    setMapping(guessMapping(nextSheet?.preview[0]?.map((value) => String(value ?? "")) ?? []));
    setResult(null);
  }

  function setLineAssignment(sourceRow: number, variableId: string) {
    setAssignments((current) => {
      const next = { ...current };
      if (variableId) next[sourceRow] = variableId;
      else delete next[sourceRow];
      return next;
    });
    setExcludedRows((current) => current.filter((row) => row !== sourceRow));
    setAnalysisConfirmed(false);
  }

  function setLineExcluded(sourceRow: number, checked: boolean) {
    setExcludedRows((current) => checked
      ? [...new Set([...current, sourceRow])]
      : current.filter((row) => row !== sourceRow));
    if (checked) {
      setAssignments((current) => {
        const next = { ...current };
        delete next[sourceRow];
        return next;
      });
    }
    setAnalysisConfirmed(false);
  }

  function applyExactSuggestions() {
    if (!result) return;
    const next = { ...assignments };
    let applied = 0;
    for (const line of result.lines) {
      if (excludedRows.includes(line.source_row) || next[line.source_row]) continue;
      const suggestion = suggestSyscohadaVariable(line);
      const candidate = suggestion.candidates[0];
      if (suggestion.status === "proposition" && candidate?.confidence === "Élevé") {
        next[line.source_row] = candidate.id;
        applied += 1;
      }
    }
    setAssignments(next);
    setAnalysisConfirmed(false);
    toast.success(`${applied} correspondance(s) exactes à confirmer dans le tableau.`);
  }

  function analyse() {
    if (!fileBuffer || !sheet) return;
    const mapped = Object.values(mapping).filter((value) => value !== undefined);
    if (mapping.account_number === undefined) return toast.error("Associez la colonne du numéro de compte.");
    if (new Set(mapped).size !== mapped.length) return toast.error("Une colonne ne peut pas être utilisée pour plusieurs champs.");
    setBusy(true);
    try {
      const actualMapping = Object.fromEntries(
        Object.entries(mapping).map(([key, index]) => [
          key,
          index === undefined ? undefined : index + (sheet.startColumn ?? 0),
        ]),
      ) as BalanceColumnMapping;
      const parsed = parseBalanceWorksheet(fileBuffer, {
        sheetName,
        headerRow: headerRow + (sheet.startRow ?? 0),
        mapping: actualMapping,
      });
      const controls = validateBalanceControls(parsed.lines, mapping);
      parsed.issues.push(...controls.issues);
      setResult(parsed);
      setAssignments({});
      setExcludedRows([]);
      setAnalysisConfirmed(false);
      setMappingPage(0);
      toast.success("Analyse terminée. Consultez les anomalies avant toute validation.");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const blocking = result?.issues.filter((issue) => issue.severity === "bloquant").length ?? 0;
  const warnings = result?.issues.length ?? 0;

  if (!ws.activeCompany) {
    return <div className="space-y-4"><PageHeader title="Importer une balance" subtitle="Aucune entreprise active." /><Panel><p className="text-sm text-muted-foreground">Créez ou sélectionnez une entreprise avant de préparer un import.</p></Panel></div>;
  }
  if (!ws.activeFiscalYear) {
    return <div className="space-y-4"><PageHeader title="Importer une balance" subtitle={ws.activeCompany.name} /><Panel><p className="text-sm text-muted-foreground">Créez un exercice comptable avant de préparer une balance.</p></Panel></div>;
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Importer une balance" subtitle={`${ws.activeCompany.name} · Exercice ${ws.activeFiscalYear.label}`} />
      <Panel title="1. Sélectionner le fichier Excel" icon={<FileSpreadsheet className="h-5 w-5 text-primary" />}>
        <div className="rounded-xl border border-dashed bg-muted/20 p-6 text-center">
          <Upload className="mx-auto h-8 w-8 text-primary" />
          <p className="mt-3 font-semibold text-navy">Déposez votre balance ou sélectionnez un fichier</p>
          <p className="mt-1 text-xs text-muted-foreground">Excel .xlsx uniquement · 10 Mo maximum · 20 000 lignes maximum</p>
          <input className="mx-auto mt-4 block max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-4 file:py-2 file:font-semibold file:text-primary-foreground" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFileChange} disabled={busy} />
          {fileName && <p className="mt-3 text-sm font-medium text-foreground">{fileName}</p>}
        </div>
      </Panel>

      {inspection && (
        <Panel title="2. Vérifier la structure et les colonnes" icon={<FileSpreadsheet className="h-5 w-5 text-primary" />}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm"><span className="font-medium">Feuille Excel</span><select className="h-10 w-full rounded-md border bg-background px-3" value={sheetName} onChange={(e) => changeSheet(e.target.value)}>{inspection.sheetNames.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
            <label className="space-y-1 text-sm"><span className="font-medium">Ligne des en-têtes</span><select className="h-10 w-full rounded-md border bg-background px-3" value={headerRow} onChange={(e) => { setHeaderRow(Number(e.target.value)); setResult(null); }}>{(sheet?.preview ?? []).map((_, index) => <option key={index} value={index}>Ligne {index + 1}</option>)}</select></label>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {fields.map((field) => (
              <label key={field.key} className="space-y-1 text-sm">
                <span className="font-medium">{field.label}{field.required ? " *" : " (facultatif)"}</span>
                <select className="h-10 w-full rounded-md border bg-background px-3" value={mapping[field.key] === undefined ? "" : String(mapping[field.key])} onChange={(e) => { setMapping((current) => ({ ...current, [field.key]: e.target.value === "" ? undefined : Number(e.target.value) })); setResult(null); }}>
                  <option value="">Non associé</option>
                  {headers.map((header, index) => <option key={index} value={index}>{header || `Colonne ${index + 1}`}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="mt-5 overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[560px] text-left text-xs">
              <tbody>{(sheet?.preview ?? []).slice(headerRow, headerRow + 5).map((row, rowIndex) => <tr key={rowIndex} className="border-b last:border-0">{row.map((value, colIndex) => <td key={colIndex} className="max-w-48 truncate px-3 py-2">{String(value ?? "—")}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">{sheet?.rowCount ?? 0} lignes détectées · {sheet?.columnCount ?? 0} colonnes</p>
            <Button variant="brand" onClick={analyse} disabled={busy || !fileBuffer}><RefreshCw className="mr-2 h-4 w-4" />Analyser la balance</Button>
          </div>
        </Panel>
      )}

      {result && (
        <Panel title="3. Résultat du contrôle" icon={<CheckCircle2 className="h-5 w-5 text-primary" />}>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-muted/40 p-4"><p className="text-xs text-muted-foreground">Lignes exploitables</p><p className="text-2xl font-bold tabular-nums">{result.lines.length.toLocaleString("fr-FR")}</p></div>
            <div className="rounded-lg bg-muted/40 p-4"><p className="text-xs text-muted-foreground">Anomalies bloquantes</p><p className="text-2xl font-bold tabular-nums">{blocking}</p></div>
            <div className="rounded-lg bg-muted/40 p-4"><p className="text-xs text-muted-foreground">Points à vérifier / alertes</p><p className="text-2xl font-bold tabular-nums">{warnings - blocking}</p></div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {Object.entries(result.totals).map(([key, value]) => <div key={key} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{fields.find((field) => field.key === key)?.label}</p><p className="font-semibold tabular-nums">{value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} XOF</p></div>)}
          </div>
          {result.issues.length > 0 && <div className="mt-5 space-y-2"><h3 className="font-semibold">Anomalies détectées</h3>{result.issues.slice(0, 100).map((issue, index) => <div key={index} className="flex gap-2 rounded-lg border p-3 text-sm"><AlertTriangle className={issue.severity === "bloquant" ? "mt-0.5 h-4 w-4 shrink-0 text-destructive" : "mt-0.5 h-4 w-4 shrink-0 text-amber-600"} /><div><p className="font-medium">{issue.message}</p><p className="text-xs text-muted-foreground">{issue.sourceRow ? `Ligne source ${issue.sourceRow} · ` : ""}{issue.code}</p></div></div>)}</div>}
          <div className="mt-5 overflow-x-auto rounded-lg border"><table className="w-full min-w-[700px] text-left text-xs"><thead className="bg-muted/50"><tr><th className="px-3 py-2">Compte</th><th className="px-3 py-2">Intitulé</th><th className="px-3 py-2 text-right">Débit période</th><th className="px-3 py-2 text-right">Crédit période</th><th className="px-3 py-2">Ligne</th></tr></thead><tbody>{result.lines.slice(0, 100).map((line) => <tr key={line.source_row} className="border-t"><td className="px-3 py-2 font-medium">{line.account_number}</td><td className="px-3 py-2">{line.account_label ?? "—"}</td><td className="px-3 py-2 text-right tabular-nums">{line.period_debit?.toLocaleString("fr-FR") ?? "—"}</td><td className="px-3 py-2 text-right tabular-nums">{line.period_credit?.toLocaleString("fr-FR") ?? "—"}</td><td className="px-3 py-2">{line.source_row}</td></tr>)}</tbody></table></div>
          <p className="mt-3 text-xs text-muted-foreground">Aperçu limité aux 100 premières lignes. Le fichier est analysé localement dans le navigateur ; aucune donnée n'est encore enregistrée dans FISFIN.</p>
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50/50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><p>Cette étape vérifie le fichier et ses colonnes. L'enregistrement sécurisé, la validation comptable et le calcul des indicateurs seront activés après raccordement aux règles serveur et aux contrôles de la base.</p></div>
        </Panel>
      )}
    </div>
  );
}
