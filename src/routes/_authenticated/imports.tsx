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
  { key: "account_number", label: "Numéro de compte", required: true, aliases: /num.*compte|compte.*num|code.*compte|account.*number|^compte$/i },
  { key: "account_label", label: "Intitulé du compte", aliases: /libell|intitul|designation|description/i },
  { key: "opening_debit", label: "Débit ouverture", aliases: /ouv.*deb|deb.*ouv/i },
  { key: "opening_credit", label: "Crédit ouverture", aliases: /ouv.*cred|cred.*ouv/i },
  { key: "period_debit", label: "Débit période", aliases: /deb.*peri|peri.*deb|mouvement.*deb|deb.*mouv/i },
  { key: "period_credit", label: "Crédit période", aliases: /cred.*peri|peri.*cred|mouvement.*cred|cred.*mouv/i },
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
  const [exclusionReasons, setExclusionReasons] = useState<Record<number, string>>({});
  const [periodType, setPeriodType] = useState<"annuelle" | "cumulee" | "periodique">("annuelle");
  const [periodMonths, setPeriodMonths] = useState(1);
  const [mappingPage, setMappingPage] = useState(0);
  const [analysisConfirmed, setAnalysisConfirmed] = useState(false);
  const [structurallyAbsentVariables, setStructurallyAbsentVariables] = useState<string[]>([]);

  const sheet = useMemo(() => inspection?.sheets.find((item) => item.name === sheetName) ?? null, [inspection, sheetName]);
  const balanceControls = useMemo(
    () => result ? validateBalanceControls(result.lines, mapping, excludedRows) : null,
    [result, mapping, excludedRows],
  );
  const activeParserIssues = result?.issues.filter(
    (issue) => issue.severity === "bloquant" && (issue.sourceRow === undefined || !excludedRows.includes(issue.sourceRow)),
  ) ?? [];
  const aggregation = useMemo(() => result ? aggregateMappedBalanceLines(result.lines, {
    mapping,
    assignments,
    excludedSourceRows: excludedRows,
    exclusionReasons,
    periodType,
    periodMonths: periodType === "cumulee" ? periodMonths : undefined,
    hasBlockingIssues: activeParserIssues.length > 0 || (balanceControls?.issues.some((issue) => issue.severity === "bloquant") ?? false),
  }) : null, [result, mapping, assignments, excludedRows, exclusionReasons, periodType, periodMonths, activeParserIssues.length, balanceControls]);
  const derivedVariables = useMemo(() => aggregation?.readyToCalculate ? deriveFinancialVariables(aggregation.variables, structurallyAbsentVariables) : null, [aggregation, structurallyAbsentVariables]);
  const financialPeriod = useMemo(() => derivedVariables && aggregation ? {
    variables: derivedVariables.variables,
    durationMonths: aggregation.durationMonths ?? undefined,
    tftProvided: false,
    structurallyAbsentVariables,
  } : null, [derivedVariables, aggregation, structurallyAbsentVariables]);
  const indicators = useMemo(() => financialPeriod ? calculateFinancialIndicators(financialPeriod) : null, [financialPeriod]);
  const financialControls = useMemo(() => financialPeriod && indicators ? evaluateFinancialControls(financialPeriod, indicators) : [], [financialPeriod, indicators]);
  const financialAlerts = useMemo(() => financialPeriod && indicators ? evaluateFinancialAlerts(financialPeriod, undefined, indicators, []) : [], [financialPeriod, indicators]);
  const mappingPageSize = 50;
  const mappingPageCount = Math.max(1, Math.ceil((result?.lines.length ?? 0) / mappingPageSize));
  const mappingPageLines = result?.lines.slice(mappingPage * mappingPageSize, (mappingPage + 1) * mappingPageSize) ?? [];
  const mappableVariables = SYSCOHADA_VARIABLES.filter((item) => item.statement !== "TFT");
  const missingDirectVariables = aggregation ? mappableVariables.filter((item) => aggregation.variables[item.id] === undefined && !(periodType === "periodique" && item.statement === "Compte de résultat")) : [];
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
    setExclusionReasons({});
    setStructurallyAbsentVariables([]);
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
    setExclusionReasons((current) => { const next = { ...current }; delete next[sourceRow]; return next; });
    if (variableId) setStructurallyAbsentVariables((current) => current.filter((id) => id !== variableId));
    setAnalysisConfirmed(false);
  }

  function setLineExcluded(sourceRow: number, checked: boolean) {
    setExcludedRows((current) => checked
      ? [...new Set([...current, sourceRow])]
      : current.filter((row) => row !== sourceRow));
    setExclusionReasons((current) => {
      const next = { ...current };
      if (checked) next[sourceRow] = "";
      else delete next[sourceRow];
      return next;
    });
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
    setStructurallyAbsentVariables((current) => current.filter((id) => !Object.values(next).includes(id)));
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
      setResult(parsed);
      setAssignments({});
      setExcludedRows([]);
      setExclusionReasons({});
      setStructurallyAbsentVariables([]);
      setAnalysisConfirmed(false);
      setMappingPage(0);
      toast.success("Analyse terminée. Consultez les anomalies avant toute validation.");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const allIssues = [...(result?.issues ?? []), ...(balanceControls?.issues ?? [])];
  const activeIssues = allIssues.filter(
    (issue) => issue.sourceRow === undefined || !excludedRows.includes(issue.sourceRow),
  );
  const blocking = activeIssues.filter((issue) => issue.severity === "bloquant").length;
  const warnings = activeIssues.length;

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
          <div className="mt-6 space-y-4 border-t pt-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold">4. Affecter les comptes aux variables SYSCOHADA</h3>
                <p className="mt-1 text-xs text-muted-foreground">Les correspondances proposées ne sont jamais validées automatiquement. Chaque ligne doit être affectée manuellement ou explicitement exclue.</p>
              </div>
              <Button type="button" variant="outline" onClick={applyExactSuggestions}>Proposer les correspondances exactes à confiance élevée</Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Type de balance</span>
                <select className="h-10 w-full rounded-md border bg-background px-3" value={periodType} onChange={(event) => { setPeriodType(event.target.value as typeof periodType); setAnalysisConfirmed(false); }}>
                  <option value="annuelle">Balance annuelle</option>
                  <option value="cumulee">Balance cumulée à date</option>
                  <option value="periodique">Balance périodique mensuelle</option>
                </select>
              </label>
              {periodType === "cumulee" && <label className="space-y-1 text-sm">
                <span className="font-medium">Nombre de mois couverts</span>
                <input type="number" min={1} max={12} className="h-10 w-full rounded-md border bg-background px-3" value={periodMonths} onChange={(event) => { setPeriodMonths(Number(event.target.value)); setAnalysisConfirmed(false); }} />
              </label>}
              <div className="rounded-lg bg-muted/40 p-3 text-xs">
                <p><strong>{Object.keys(assignments).length}</strong> ligne(s) affectée(s)</p>
                <p><strong>{aggregation?.unmappedRows.length ?? result.lines.length}</strong> ligne(s) non affectée(s)</p>
                <p><strong>{excludedRows.length}</strong> ligne(s) explicitement exclue(s)</p>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[1120px] text-left text-xs">
                <thead className="bg-muted/50">
                  <tr><th className="px-3 py-2">Ligne / compte</th><th className="px-3 py-2">Intitulé source</th><th className="px-3 py-2">Suggestion du référentiel</th><th className="px-3 py-2">Variable SYSCOHADA confirmée</th><th className="px-3 py-2">Exclure</th></tr>
                </thead>
                <tbody>
                  {mappingPageLines.map((line) => {
                    const suggestion = suggestSyscohadaVariable(line);
                    const candidate = suggestion.candidates[0];
                    const excluded = excludedRows.includes(line.source_row);
                    return (
                      <tr key={line.source_row} className="border-t align-middle">
                        <td className="whitespace-nowrap px-3 py-2">{line.source_row} · {line.account_number}</td>
                        <td className="max-w-56 px-3 py-2">{line.account_label ?? "Intitulé absent"}</td>
                        <td className="px-3 py-2">
                          {suggestion.status === "proposition" && candidate
                            ? <span>{candidate.id} · {candidate.label} <span className="text-muted-foreground">({candidate.confidence})</span></span>
                            : suggestion.status === "ambigue" ? "Correspondance ambiguë" : "Aucune correspondance exacte"}
                        </td>
                        <td className="px-3 py-2">
                          <select className="h-9 w-full min-w-72 rounded-md border bg-background px-2" value={assignments[line.source_row] ?? ""} disabled={excluded} onChange={(event) => setLineAssignment(line.source_row, event.target.value)}>
                            <option value="">Choisir une variable…</option>
                            {mappableVariables.map((item) => <option key={item.id} value={item.id}>{item.id} — {item.label}</option>)}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <div className="space-y-2"><label className="flex items-center gap-2"><input type="checkbox" checked={excluded} onChange={(event) => setLineExcluded(line.source_row, event.target.checked)} /><span>Exclure</span></label>{excluded && <input aria-label="Motif d’exclusion" className="h-8 w-64 rounded-md border bg-background px-2" placeholder="Motif obligatoire (10–500 caractères)" value={exclusionReasons[line.source_row] ?? ""} onChange={(event) => { setExclusionReasons((current) => ({ ...current, [line.source_row]: event.target.value })); setAnalysisConfirmed(false); }} />}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">Page {mappingPage + 1} / {mappingPageCount} · 50 lignes par page · les affectations sont conservées entre les pages.</p>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" disabled={mappingPage === 0} onClick={() => setMappingPage((page) => Math.max(0, page - 1))}>Précédent</Button>
                <Button type="button" variant="outline" size="sm" disabled={mappingPage + 1 >= mappingPageCount} onClick={() => setMappingPage((page) => Math.min(mappingPageCount - 1, page + 1))}>Suivant</Button>
              </div>
            </div>
            {aggregation && aggregation.issues.length > 0 && <div className="space-y-1 rounded-lg border border-amber-300/70 bg-amber-50/40 p-3 text-xs text-amber-900">{aggregation.issues.slice(0, 10).map((message, index) => <p key={index}>{message}</p>)}</div>}
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-semibold">Déclarer des postes réellement absents ({structurallyAbsentVariables.length} sélectionné(s))</summary>
              <p className="mt-2 text-xs text-muted-foreground">À utiliser uniquement si vous avez vérifié que le poste est réellement absent de la balance source. Un poste déclaré absent est traité à zéro, et les indicateurs concernés passent en « à vérifier ». Ne cochez pas un poste simplement parce qu'il n'a pas encore été affecté.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {missingDirectVariables.map((item) => (
                  <label key={item.id} className="flex items-start gap-2 rounded-md bg-muted/30 p-2 text-xs">
                    <input type="checkbox" checked={structurallyAbsentVariables.includes(item.id)} onChange={(event) => {
                      setStructurallyAbsentVariables((current) => event.target.checked
                        ? [...new Set([...current, item.id])]
                        : current.filter((id) => id !== item.id));
                      setAnalysisConfirmed(false);
                    }} />
                    <span><strong>{item.id}</strong> · {item.label}</span>
                  </label>
                ))}
              </div>
            </details>
            {derivedVariables && derivedVariables.assumedAbsentIds.length > 0 && <p className="rounded-lg border border-amber-300/70 bg-amber-50/40 p-3 text-xs text-amber-900">Réserve : {derivedVariables.assumedAbsentIds.length} poste(s) déclaré(s) absent(s). Les indicateurs calculés sont marqués « à vérifier ».</p>}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
              <p className="text-sm">{aggregation?.readyToCalculate ? "Toutes les lignes sont affectées ou explicitement exclues. Vous pouvez lancer le calcul." : "Le calcul reste verrouillé tant qu'une ligne n'est pas affectée/exclue ou qu'une anomalie bloquante subsiste."}</p>
              <Button type="button" variant="brand" disabled={!aggregation?.readyToCalculate} onClick={() => setAnalysisConfirmed(true)}>Calculer les indicateurs financiers</Button>
            </div>
            {analysisConfirmed && indicators && (
              <div className="space-y-4 rounded-xl border p-4">
                <div>
                  <h3 className="font-semibold">5. Analyse financière calculée</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Les valeurs manquantes restent non calculables. Aucun TFT n'a été inventé et aucun exercice N-1 n'a été importé dans cette analyse.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {Object.entries(indicators).map(([id, item]) => (
                    <div key={id} className="rounded-lg bg-muted/30 p-3">
                      <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">{id}</span><span className="text-[10px] text-muted-foreground">{item.status.replaceAll("_", " ")}</span></div>
                      <p className="mt-1 text-lg font-semibold tabular-nums">{typeof item.value === "number" ? item.value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : item.value ?? "Non calculable"}</p>
                      <p className="text-[11px] text-muted-foreground">{item.unit} · {item.formula}</p>
                    </div>
                  ))}
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="space-y-2">
                    <h4 className="font-semibold">Alertes financières</h4>
                    {financialAlerts.length === 0 ? <p className="text-xs text-muted-foreground">Aucune alerte calculable sur les données disponibles.</p> : financialAlerts.map((alert) => <div key={alert.id} className="rounded-lg border p-3 text-xs"><p className="font-semibold">{alert.id} · {alert.name}</p><p className="mt-1">{alert.message}</p><p className="mt-1 text-muted-foreground">{alert.severity}</p></div>)}
                  </div>
                  <div className="space-y-2">
                    <h4 className="font-semibold">Contrôles de cohérence</h4>
                    {financialControls.filter((control) => control.status !== "ok").slice(0, 12).map((control) => <div key={control.id} className="rounded-lg border p-3 text-xs"><p className="font-semibold">{control.id} · {control.name}</p><p className="mt-1">{control.message}</p><p className="mt-1 text-muted-foreground">{control.status} · {control.severity}</p></div>)}
                    <p className="text-[11px] text-muted-foreground">Les diagnostics comparatifs nécessitent un exercice N-1. Les contrôles TFT restent non applicables tant qu'un tableau des flux n'est pas fourni.</p>
                  </div>
                </div>
              </div>
            )}
          </div>
          {allIssues.length > 0 && <div className="mt-5 space-y-2"><h3 className="font-semibold">Anomalies détectées</h3>{allIssues.slice(0, 100).map((issue, index) => <div key={index} className="flex gap-2 rounded-lg border p-3 text-sm"><AlertTriangle className={issue.severity === "bloquant" ? "mt-0.5 h-4 w-4 shrink-0 text-destructive" : "mt-0.5 h-4 w-4 shrink-0 text-amber-600"} /><div><p className="font-medium">{issue.message}</p><p className="text-xs text-muted-foreground">{issue.sourceRow ? `Ligne source ${issue.sourceRow} · ` : ""}{issue.code}</p></div></div>)}</div>}
          <div className="mt-5 overflow-x-auto rounded-lg border"><table className="w-full min-w-[700px] text-left text-xs"><thead className="bg-muted/50"><tr><th className="px-3 py-2">Compte</th><th className="px-3 py-2">Intitulé</th><th className="px-3 py-2 text-right">Débit période</th><th className="px-3 py-2 text-right">Crédit période</th><th className="px-3 py-2">Ligne</th></tr></thead><tbody>{result.lines.slice(0, 100).map((line) => <tr key={line.source_row} className="border-t"><td className="px-3 py-2 font-medium">{line.account_number}</td><td className="px-3 py-2">{line.account_label ?? "—"}</td><td className="px-3 py-2 text-right tabular-nums">{line.period_debit?.toLocaleString("fr-FR") ?? "—"}</td><td className="px-3 py-2 text-right tabular-nums">{line.period_credit?.toLocaleString("fr-FR") ?? "—"}</td><td className="px-3 py-2">{line.source_row}</td></tr>)}</tbody></table></div>
          <p className="mt-3 text-xs text-muted-foreground">Aperçu limité aux 100 premières lignes. Le fichier est analysé localement dans le navigateur ; aucune donnée n'est encore enregistrée dans FISFIN.</p>
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50/50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><p>Cette étape vérifie le fichier et ses colonnes. L'enregistrement sécurisé, la validation comptable et le calcul des indicateurs seront activés après raccordement aux règles serveur et aux contrôles de la base.</p></div>
        </Panel>
      )}
    </div>
  );
}
