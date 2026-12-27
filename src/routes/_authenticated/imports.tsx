import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { processBalanceImport } from "@/lib/accounting/balance-import.functions";

import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/lib/workspace";
import { validateBalanceControls } from "@/lib/accounting/balance-validation";
import { aggregateMappedBalanceLines, deriveFinancialVariables, suggestSyscohadaVariable, SYSCOHADA_VARIABLES } from "@/lib/accounting/syscohada-mapping";
import { calculateFinancialIndicators, DERIVED_FINANCIAL_VARIABLE_IDS, getFinancialIndicatorName, getReadableFinancialFormula, type IndicatorId } from "@/lib/accounting/financial-engine";
import { evaluateFinancialAlerts } from "@/lib/accounting/financial-insights";
import { evaluateFinancialControls } from "@/lib/accounting/financial-controls";
import { severityLabel } from "@/lib/accounting/dashboard-metrics";
import { dbErrorMessage } from "@/lib/validation";
import {
  countInclusiveMonths,
  type BalanceColumn,
  type BalanceColumnMapping,
  type ParseBalanceResult,
  type WorkbookInspection,
} from "@/lib/accounting/balance-workbook";

export const Route = createFileRoute("/_authenticated/imports")({
  head: () => ({ meta: [{ title: "Importer une balance | FISFIN" }, { name: "description", content: "Préparez et contrôlez une balance comptable Excel ou CSV avant son intégration." }, { property: "og:title", content: "Importer une balance | FISFIN" }, { property: "og:description", content: "Préparez et contrôlez vos balances comptables dans FISFIN." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: BalanceImportPage,
});

const MAX_BALANCE_FILE_BYTES = 10 * 1024 * 1024;
function importStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    brouillon: "Brouillon",
    analyse: "Analysée",
    valide: "Validée",
    remplace: "Remplacée",
    archive: "Retirée",
    retire: "Retirée",
    abandonne: "Abandonnée",
  };
  return labels[status] ?? status.replaceAll("_", " ");
}

function financialStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    calcule: "Calculé",
    non_calculable: "Non calculable",
    non_applicable: "Non applicable",
    a_verifier: "À vérifier",
    non_pertinent: "Non pertinent",
  };
  return labels[status] ?? status.replaceAll("_", " ");
}


const fields: { key: BalanceColumn; label: string; required?: boolean; aliases: RegExp }[] = [
  { key: "account_number", label: "Numéro de compte", required: true, aliases: /num.*compte|compte.*num|code.*compte|account.*number|^compte$/i },
  { key: "account_label", label: "Intitulé du compte", aliases: /libell|intitul|designation|description/i },
  { key: "opening_debit", label: "Débit ouverture", aliases: /solde.*initial.*deb|initial.*solde.*deb|ouv.*deb|deb.*ouv/i },
  { key: "opening_credit", label: "Crédit ouverture", aliases: /solde.*initial.*cred|initial.*solde.*cred|ouv.*cred|cred.*ouv/i },
  { key: "period_debit", label: "Débit période", aliases: /deb.*peri|peri.*deb|mouvement.*deb|deb.*mouv/i },
  { key: "period_credit", label: "Crédit période", aliases: /cred.*peri|peri.*cred|mouvement.*cred|cred.*mouv/i },
  { key: "closing_debit", label: "Débit clôture", aliases: /solde.*final.*deb|final.*solde.*deb|clot.*deb|deb.*clot/i },
  { key: "closing_credit", label: "Crédit clôture", aliases: /solde.*final.*cred|final.*solde.*cred|clot.*cred|cred.*clot/i },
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
  const navigate = useNavigate();
  const [fileName, setFileName] = useState("");
  const [fileType, setFileType] = useState<"xlsx" | "csv">("xlsx");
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
  const periodType = "periodique" as const;
  const [periodMonths, setPeriodMonths] = useState(1);
  const [mappingPage, setMappingPage] = useState(0);
  const [analysisConfirmed, setAnalysisConfirmed] = useState(false);
  const [structurallyAbsentVariables, setStructurallyAbsentVariables] = useState<string[]>([]);
  const [persisting, setPersisting] = useState(false);
  const [persistedImportId, setPersistedImportId] = useState<string | null>(null);
  const [sourceUploaded, setSourceUploaded] = useState(false);
  const [persistedStatus, setPersistedStatus] = useState<string | null>(null);
  const [persistError, setPersistError] = useState<string | null>(null);
  const [persistedIssues, setPersistedIssues] = useState<Array<{ id: string; code: string; severity: string; message: string; source_row: number | null; acknowledged_at: string | null }>>([]);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [replacementReason, setReplacementReason] = useState("");
  const [importHistory, setImportHistory] = useState<Array<{ id: string; file_name: string; status: string; version: number; is_reference: boolean; period_start: string; period_end: string; created_at: string; analysed_at: string | null; summary: Record<string, unknown> | null }>>([]);
  const [historyReload, setHistoryReload] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const periodMonthOptions = useMemo(() => {
    const startDate = ws.activeFiscalYear?.start_date;
    if (!startDate) return [];
    const start = new Date(`${startDate}T00:00:00.000Z`);
    const monthCount = countInclusiveMonths(startDate, ws.activeFiscalYear?.end_date ?? "") ?? 12;
    return Array.from({ length: monthCount }, (_, index) => {
      const month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + index, 1));
      return {
        value: String(index + 1),
        label: new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(month),
      };
    });
  }, [ws.activeFiscalYear?.start_date, ws.activeFiscalYear?.end_date]);

  useEffect(() => {
    let active = true;
    async function loadHistory() {
      if (!ws.activeCompany?.id || !ws.activeFiscalYear?.id) { setImportHistory([]); return; }
      setHistoryLoading(true);
      const { data, error } = await supabase.from("balance_imports")
        .select("id, file_name, status, version, is_reference, period_start, period_end, created_at, analysed_at, summary")
        .eq("company_id", ws.activeCompany.id)
        .eq("fiscal_year_id", ws.activeFiscalYear.id)
        .eq("balance_type", "mensuelle")
        .eq("amount_basis", "periodique")
        .order("created_at", { ascending: false })
        .limit(20);
      if (active) {
        if (error) toast.error("Impossible de charger la liste des imports : " + error.message);
        else setImportHistory((data ?? []) as typeof importHistory);
        setHistoryLoading(false);
      }
    }
    void loadHistory();
    return () => { active = false; };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id, historyReload]);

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
    periodMonths: 1,
    hasBlockingIssues: activeParserIssues.length > 0 || (balanceControls?.issues.some((issue) => issue.severity === "bloquant") ?? false),
  }) : null, [result, mapping, assignments, excludedRows, exclusionReasons, activeParserIssues.length, balanceControls]);
  const mappableVariables = SYSCOHADA_VARIABLES.filter((item) => item.statement !== "TFT" && !DERIVED_FINANCIAL_VARIABLE_IDS.has(item.id));
  // Les postes absents ne deviennent des zéros que lorsque tous les postes
  // manquants ont été explicitement couverts par la confirmation de complétude.
  const missingDirectVariables = aggregation
    ? mappableVariables.filter((item) => !DERIVED_FINANCIAL_VARIABLE_IDS.has(item.id) && aggregation.variables[item.id] === undefined)
    : [];
  const completenessConfirmed = missingDirectVariables.length > 0
    && missingDirectVariables.every((item) => structurallyAbsentVariables.includes(item.id));
  const confirmedAbsentVariables = completenessConfirmed
    ? missingDirectVariables.map((item) => item.id)
    : [];
  const derivedVariables = useMemo(() => aggregation?.readyToCalculate
    ? deriveFinancialVariables(aggregation.variables, confirmedAbsentVariables, periodType)
    : null, [aggregation, confirmedAbsentVariables, periodType]);
  const financialPeriod = useMemo(() => {
    if (!derivedVariables || !aggregation) return null;
    const openingVariables = { ...aggregation.openingVariables };
    for (const variableId of derivedVariables.assumedAbsentIds) {
      if (openingVariables[variableId] === undefined) openingVariables[variableId] = 0;
    }
    return {
      variables: derivedVariables.variables,
      openingVariables,
      openingBalancesComplete: aggregation.openingBalancesComplete,
      ...(aggregation.durationMonths === null ? {} : { durationMonths: aggregation.durationMonths }),
      tftProvided: false,
      structurallyAbsentVariables: derivedVariables.assumedAbsentIds,
      derivedVariableIds: derivedVariables.derivedIds,
      periodType,
      yearToDateNetIncome: periodMonths === 1 && typeof derivedVariables.variables.V342 === "number"
        ? derivedVariables.variables.V342
        : null,
    };
  }, [derivedVariables, aggregation, periodType, periodMonths]);
  const indicators = useMemo(() => financialPeriod ? calculateFinancialIndicators(financialPeriod) : null, [financialPeriod]);
  const financialControls = useMemo(() => financialPeriod && indicators ? evaluateFinancialControls(financialPeriod, indicators) : [], [financialPeriod, indicators]);
  const financialAlerts = useMemo(() => financialPeriod && indicators ? evaluateFinancialAlerts(financialPeriod, undefined, indicators, []) : [], [financialPeriod, indicators]);
  const mappingPageSize = 50;
  const mappingPageCount = Math.max(1, Math.ceil((result?.lines.length ?? 0) / mappingPageSize));
  const mappingPageLines = result?.lines.slice(mappingPage * mappingPageSize, (mappingPage + 1) * mappingPageSize) ?? [];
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
    setPersistedImportId(null);
    setSourceUploaded(false);
    setPersistedStatus(null);
    setPersistError(null);
    setPersistedIssues([]);
    setReplaceExisting(false);
    setReplacementReason("");
    setAnalysisConfirmed(false);
    setMappingPage(0);
    setInspection(null);
    setFileBuffer(null);
    const extension = file.name.toLowerCase().split(".").pop();
    const nextFileType = extension === "csv" ? "csv" : extension === "xlsx" ? "xlsx" : null;
    if (!nextFileType) {
      toast.error("Format non accepté. Sélectionnez un fichier Excel .xlsx ou un fichier CSV.");
      event.target.value = "";
      return;
    }
    setFileType(nextFileType);
    if (file.size === 0 || file.size > MAX_BALANCE_FILE_BYTES) {
      toast.error("Le fichier doit peser entre 1 octet et 10 Mo.");
      event.target.value = "";
      return;
    }
    setBusy(true);
    try {
      const buffer = await file.arrayBuffer();
      const { inspectBalanceWorkbook } = await import("@/lib/accounting/balance-workbook");
      const workbook = inspectBalanceWorkbook(buffer, nextFileType);
      setFileName(file.name);
      setFileBuffer(buffer);
      setInspection(workbook);
      const firstSheet = workbook.sheets[0];
      setSheetName(firstSheet?.name ?? "");
      setHeaderRow(0);
      setMapping(guessMapping(firstSheet?.preview[0]?.map((value) => String(value ?? "")) ?? []));
      toast.success("Fichier chargé. Vérifiez les données et les colonnes avant l'analyse.");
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

  function invalidatePersistedAnalysis() {
    // Toute modification des affectations ou des déclarations de complétude rend
    // le dernier contrôle serveur obsolète. Ne pas laisser valider l'ancien snapshot.
    setPersistedStatus(null);
    setPersistedIssues([]);
    setPersistError(null);
    setAnalysisConfirmed(false);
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
    invalidatePersistedAnalysis();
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
    invalidatePersistedAnalysis();
  }

  function applyExactSuggestions() {
    if (!result) return;
    const next = { ...assignments };
    let applied = 0;
    for (const line of result.lines) {
      if (excludedRows.includes(line.source_row)) continue;
      const suggestion = suggestSyscohadaVariable(line);
      const candidate = suggestion.candidates[0];
      if (suggestion.status !== "proposition" || candidate?.confidence !== "Élevé") continue;
      // Ne jamais écraser une affectation existante sans règle de migration explicite et vérifiée.
      if (next[line.source_row]) continue;
      next[line.source_row] = candidate.id;
      applied += 1;
    }
    setAssignments(next);
    setStructurallyAbsentVariables((current) => current.filter((id) => !Object.values(next).includes(id)));
    invalidatePersistedAnalysis();
    toast.success(`${applied} nouvelle(s) correspondance(s) exacte(s) proposée(s). Les affectations existantes ont été conservées.`);
  }

  async function analyse() {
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
      const { parseBalanceWorksheet } = await import("@/lib/accounting/balance-workbook");
      const parsed = parseBalanceWorksheet(fileBuffer, {
        sheetName,
        headerRow: headerRow + (sheet.startRow ?? 0),
        mapping: actualMapping,
        fileType,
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

  function getSelectedPeriod() {
    if (!ws.activeFiscalYear) throw new Error("Aucun exercice actif.");
    const fy = ws.activeFiscalYear;
    const start = new Date(`${fy.start_date}T00:00:00.000Z`);
    const monthStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + periodMonths - 1, 1));
    const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0));
    const firstOfMonth = monthStart.toISOString().slice(0, 10);
    return {
      balance_type: "mensuelle" as const,
      amount_basis: "periodique" as const,
      period_start: firstOfMonth < fy.start_date ? fy.start_date : firstOfMonth,
      period_end: monthEnd.toISOString().slice(0, 10) > fy.end_date ? fy.end_date : monthEnd.toISOString().slice(0, 10),
    };
  }

  async function saveAndProcess() {
    if (!fileBuffer || !result || !ws.activeCompany || !ws.activeFiscalYear || !sheet) return;
    if (mapping.account_number === undefined) return toast.error("Associez la colonne du numéro de compte.");
    if (!aggregation?.readyToCalculate) return toast.error("Affectez chaque ligne à une variable SYSCOHADA ou excluez-la explicitement avant l'enregistrement.");
    const invalidExclusion = excludedRows.find((row) => {
      const reason = (exclusionReasons[row] ?? "").trim();
      return reason.length < 10 || reason.length > 500;
    });
    if (invalidExclusion !== undefined) return toast.error(`Le motif d'exclusion de la ligne ${invalidExclusion} doit contenir entre 10 et 500 caractères.`);
    if (!Number.isInteger(periodMonths) || periodMonths < 1 || periodMonths > periodMonthOptions.length) {
      return toast.error("Indiquez un nombre de mois valide, entre 1 et 12.");
    }

    setPersistError(null);
    setPersisting(true);
    try {
      let importId = persistedImportId;
      if (!importId) {
        const period = getSelectedPeriod();
        const { data: draft, error: draftError } = await supabase.from("balance_imports").insert({
          company_id: ws.activeCompany.id,
          fiscal_year_id: ws.activeFiscalYear.id,
          ...period,
          file_name: fileName,
          file_size: fileBuffer.byteLength,
        }).select("id").single();
        if (draftError || !draft) throw new Error(draftError ? dbErrorMessage(draftError) : "Impossible de créer le brouillon.");
        importId = draft.id;
        setPersistedImportId(importId);
      }

      if (!sourceUploaded) {
        const sourceName = "source." + fileType;
        const path = ws.activeCompany.id + "/" + importId + "/" + sourceName;
        const { error: uploadError } = await supabase.storage.from("balances").upload(path, fileBuffer, {
          contentType: fileType === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          upsert: false,
        });
        if (uploadError) {
          const { data: existingObjects } = await supabase.storage.from("balances").list(ws.activeCompany.id + "/" + importId, { search: sourceName });
          if (!existingObjects?.some((object) => object.name === sourceName)) throw uploadError;
        }
        setSourceUploaded(true);
      }

      const actualMapping = Object.fromEntries(
        Object.entries(mapping).filter(([, index]) => index !== undefined).map(([key, index]) => [key, index! + (sheet.startColumn ?? 0)]),
      ) as BalanceColumnMapping;

      const processed = await processBalanceImport({
        data: {
          importId,
          fileType,
          sheetName,
          headerRow: headerRow + (sheet.startRow ?? 0),
          mapping: actualMapping as Required<Pick<BalanceColumnMapping, "account_number">> & BalanceColumnMapping,
          excludedRows,
          exclusionReasons: Object.fromEntries(Object.entries(exclusionReasons).map(([row, reason]) => [String(row), reason])),
          variableAssignments: Object.fromEntries(Object.entries(assignments)),
          periodType,
          periodMonths,
          structurallyAbsentVariables,
          completenessConfirmed: missingDirectVariables.length > 0 && missingDirectVariables.every((item) => structurallyAbsentVariables.includes(item.id)),
        },
      });
      setPersistedStatus(processed.status);
      setPersistError(null);
      setPersistedIssues(processed.issues);
      setHistoryReload((value) => value + 1);
      toast.success(`Balance enregistrée et relue côté serveur : ${processed.summary.includedLines} ligne(s) incluses, ${processed.summary.blockingIssues} anomalie(s) bloquante(s).`);
      if (processed.status === "analyse" && processed.summary.blockingIssues === 0) {
        toast.success("Votre tableau de bord est prêt avec la prévisualisation de cette analyse.");
        await navigate({ to: "/tableau-de-bord" });
      }
    } catch (error) {
      const message = (error as Error).message || "L'enregistrement sécurisé a échoué. Vous pouvez réessayer sans retéléverser le fichier.";
      setPersistError(message);
      toast.error(message);
    } finally {
      setPersisting(false);
    }
  }

  async function selectHistoryImport(importId: string) {
    const selected = importHistory.find((item) => item.id === importId);
    if (!selected || busy) return;
    setBusy(true);
    try {
      const { data: storedImport, error: importError } = await supabase.from("balance_imports")
        .select("id, company_id, file_name, status, balance_type, amount_basis, period_start, period_end, sheet_name, header_row, column_mapping, excluded_rows")
        .eq("id", importId)
        .eq("company_id", ws.activeCompany?.id ?? "")
        .single();
      if (importError) throw new Error("Impossible de relire les paramètres de cet import : " + dbErrorMessage(importError));
      if (!storedImport) throw new Error("Cet import est introuvable dans l’entreprise active.");

      setPersistedImportId(importId);
      setPersistedStatus(storedImport.status);
      setPersistedIssues([]);
      setReplaceExisting(false);
      setReplacementReason("");
      setPersistError(null);
      setAnalysisConfirmed(false);
      setFileBuffer(null);
      setResult(null);
      setInspection(null);
      setFileName("");
      setFileType("xlsx");
      setSheetName("");
      setHeaderRow(0);
      setMapping({});
      setAssignments({});
      setExcludedRows([]);
      setExclusionReasons({});
      setStructurallyAbsentVariables([]);
      setPeriodMonths(1);
      setSourceUploaded(false);

      const { data: issues, error: issuesError } = await supabase.from("balance_import_issues")
        .select("id, code, severity, message, source_row, acknowledged_at")
        .eq("import_id", importId)
        .order("created_at", { ascending: true });
      if (issuesError) throw new Error("Impossible de relire les anomalies de cet import : " + dbErrorMessage(issuesError));
      setPersistedIssues(issues ?? []);

      // Un brouillon ou une analyse peut être repris sans retéléverser le fichier :
      // le serveur le relira à nouveau depuis le bucket privé et recalculera son empreinte.
      if (storedImport.status === "brouillon" || storedImport.status === "analyse") {
        const folder = `${storedImport.company_id}/${importId}`;
        const { data: objects, error: listError } = await supabase.storage.from("balances").list(folder);
        if (listError) throw new Error("Impossible de retrouver le fichier source privé : " + listError.message);
        const sourceObject = objects?.find((object) => object.name === "source.xlsx" || object.name === "source.csv");
        if (!sourceObject) throw new Error("Le fichier source de cet import est introuvable dans le stockage privé.");

        const fileType = sourceObject.name.endsWith(".csv") ? "csv" : "xlsx";
        const { data: sourceBlob, error: downloadError } = await supabase.storage.from("balances").download(`${folder}/${sourceObject.name}`);
        if (downloadError || !sourceBlob) throw new Error("Impossible de télécharger le fichier source privé : " + (downloadError?.message ?? "fichier absent."));
        const buffer = await sourceBlob.arrayBuffer();

        const { inspectBalanceWorkbook, parseBalanceWorksheet } = await import("@/lib/accounting/balance-workbook");
        const workbook = inspectBalanceWorkbook(buffer, fileType);
        const storedSheetName = storedImport.sheet_name ?? workbook.sheetNames[0] ?? "";
        const selectedSheet = workbook.sheets.find((item) => item.name === storedSheetName);
        if (!selectedSheet) throw new Error("La feuille d'origine de cet import n'est plus disponible dans le fichier source.");

        const metadata = (storedImport.column_mapping ?? {}) as Record<string, unknown>;
        const columnKeys: BalanceColumn[] = ["account_number", "account_label", "opening_debit", "opening_credit", "period_debit", "period_credit", "closing_debit", "closing_credit"];
        const actualMapping = Object.fromEntries(
          columnKeys.filter((key) => typeof metadata[key] === "number").map((key) => [key, Number(metadata[key])]),
        ) as BalanceColumnMapping;
        const relativeMapping = Object.fromEntries(
          Object.entries(actualMapping).map(([key, index]) => [key, index - (selectedSheet.startColumn ?? 0)]),
        ) as BalanceColumnMapping;
        const actualHeaderRow = Number(storedImport.header_row ?? 0);
        const relativeHeaderRow = Math.max(0, actualHeaderRow - (selectedSheet.startRow ?? 0));
        const parsed = parseBalanceWorksheet(buffer, {
          sheetName: storedSheetName,
          headerRow: actualHeaderRow,
          mapping: actualMapping,
          fileType,
        });

        const rawAssignments = metadata["variableAssignments"] && typeof metadata["variableAssignments"] === "object"
          ? metadata["variableAssignments"] as Record<string, unknown>
          : {};
        const restoredAssignments = Object.fromEntries(
          Object.entries(rawAssignments).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
        ) as Record<number, string>;
        const rawExcluded = Array.isArray(storedImport.excluded_rows)
          ? storedImport.excluded_rows as Array<{ source_row?: number; reason?: string }>
          : [];
        const restoredExcludedRows = rawExcluded.map((item) => Number(item.source_row)).filter(Number.isInteger);
        const restoredReasons = Object.fromEntries(rawExcluded.map((item) => [Number(item.source_row), item.reason ?? ""])) as Record<number, string>;
        const rawAbsent = Array.isArray(metadata["structurallyAbsentVariables"])
          ? metadata["structurallyAbsentVariables"].filter((value): value is string => typeof value === "string")
          : [];
        const fiscalStart = new Date(`${ws.activeFiscalYear?.start_date ?? storedImport.period_start}T00:00:00.000Z`);
        const importedStart = new Date(`${storedImport.period_start}T00:00:00.000Z`);
        const restoredPeriodMonths = Math.max(1, Math.min(12,
          (importedStart.getUTCFullYear() - fiscalStart.getUTCFullYear()) * 12 + importedStart.getUTCMonth() - fiscalStart.getUTCMonth() + 1,
        ));

        setFileName(storedImport.file_name);
        setFileType(fileType);
        setFileBuffer(buffer);
        setInspection(workbook);
        setSheetName(storedSheetName);
        setHeaderRow(relativeHeaderRow);
        setMapping(relativeMapping);
        setResult(parsed);
        setAssignments(restoredAssignments);
        setExcludedRows(restoredExcludedRows);
        setExclusionReasons(restoredReasons);
        setStructurallyAbsentVariables(rawAbsent);
        setPeriodMonths(restoredPeriodMonths);
        setSourceUploaded(true);
        setMappingPage(0);
        toast.success("Import chargé depuis le stockage privé. Corrigez les affectations ou confirmez les postes absents, puis relancez le contrôle serveur.");
      }
    } catch (error) {
      toast.error((error as Error).message || "Impossible de reprendre cet import.");
    } finally {
      setBusy(false);
    }
  }

  async function acknowledgePersistedIssue(issueId: string) {
    if (!persistedImportId || actionBusy) return;
    setActionBusy(true);
    try {
      const { error } = await supabase.rpc("acknowledge_balance_issue", { _issue_id: issueId });
      if (error) return toast.error(dbErrorMessage(error));
      const { data, error: readError } = await supabase.from("balance_import_issues")
        .select("id, code, severity, message, source_row, acknowledged_at")
        .eq("import_id", persistedImportId).order("created_at", { ascending: true });
      if (readError) return toast.error(dbErrorMessage(readError));
      setPersistedIssues(data ?? []);
      setHistoryReload((value) => value + 1);
      toast.success("Point à vérifier confirmé et journalisé.");
    } finally {
      setActionBusy(false);
    }
  }

  async function validatePersistedImport() {
    if (!persistedImportId || actionBusy) return;
    if (replaceExisting && replacementReason.trim().length < 10) return toast.error("Le motif de remplacement doit contenir au moins 10 caractères.");
    setActionBusy(true);
    try {
      const { data, error } = await supabase.rpc("validate_balance_import", {
        _import_id: persistedImportId,
        _replace: replaceExisting,
        ...(replaceExisting ? { _reason: replacementReason.trim() } : {}),
        _make_reference: true,
      });
      if (error) return toast.error(dbErrorMessage(error));
      if (!data) return toast.error("La validation n'a retourné aucun résultat.");
      setPersistedStatus("valide");
      setHistoryReload((value) => value + 1);
      toast.success(`Balance validée. Version ${data.version} enregistrée comme source comptable.`);
    } finally {
      setActionBusy(false);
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
      <PageHeader title="Importer une balance" subtitle={ws.activeCompany.name + " · Exercice " + ws.activeFiscalYear.label} />
      <Panel title="Historique des imports" icon={<FileSpreadsheet className="h-5 w-5 text-primary" />}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:flex sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">Les 20 derniers imports de l’entreprise et de l’exercice actifs, y compris les brouillons, analyses et versions validées.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => setHistoryReload((value) => value + 1)} disabled={historyLoading}>{historyLoading ? "Actualisation…" : "Actualiser"}</Button>
        </div>
        {importHistory.length === 0
          ? <p className="mt-4 rounded-lg bg-muted/30 p-4 text-sm text-muted-foreground">{historyLoading ? "Chargement de l’historique…" : "Aucun import enregistré pour cet exercice."}</p>
          : <div className="mt-4 divide-y rounded-lg border">
            {importHistory.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{item.file_name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{item.period_start} → {item.period_end} · {new Date(item.created_at).toLocaleString("fr-FR")} · Version {item.version}{item.is_reference ? " · Référence" : ""}</p>
                  <p className="mt-1 text-xs text-muted-foreground">État : {importStatusLabel(item.status)}{item.analysed_at ? " · Analyse serveur effectuée" : ""}</p>
                </div>
                <Button type="button" size="sm" variant={persistedImportId === item.id ? "brand" : "outline"} disabled={busy} onClick={() => void selectHistoryImport(item.id)}>{persistedImportId === item.id ? "Sélectionné" : item.status === "analyse" || item.status === "brouillon" ? "Reprendre" : "Consulter"}</Button>
              </div>
            ))}
          </div>}
        {persistedImportId && !result && <div className="mt-4 space-y-3 rounded-lg border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Détail de l’import sélectionné · {persistedStatus ? importStatusLabel(persistedStatus) : "État inconnu"}</p>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setPersistedImportId(null); setPersistedStatus(null); setPersistedIssues([]); }}>Fermer</Button>
          </div>
          {persistedIssues.length === 0
            ? <p className="text-xs text-muted-foreground">Aucune anomalie enregistrée, ou aucune analyse serveur disponible.</p>
            : persistedIssues.map((issue) => <div key={issue.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background p-2">
              <div className="min-w-0"><p className="text-xs font-medium">{issue.code} · {issue.message}</p><p className="text-[11px] text-muted-foreground">{issue.source_row ? "Ligne " + issue.source_row + " · " : ""}{severityLabel(issue.severity)}{issue.acknowledged_at ? " · confirmé" : ""}</p></div>
              {persistedStatus === "analyse" && issue.severity === "a_verifier" && !issue.acknowledged_at && <Button type="button" size="sm" variant="outline" disabled={actionBusy} onClick={() => void acknowledgePersistedIssue(issue.id)}>Confirmer</Button>}
            </div>)}
          {persistedStatus === "analyse" && <div className="space-y-3">
            <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={replaceExisting} onChange={(event) => setReplaceExisting(event.target.checked)} /><span>Remplacer une balance déjà validée pour cette même période.</span></label>
            {replaceExisting && <label className="block space-y-1 text-xs"><span>Motif obligatoire (10 à 500 caractères)</span><textarea className="min-h-20 w-full rounded-md border bg-background p-2" maxLength={500} value={replacementReason} onChange={(event) => setReplacementReason(event.target.value)} /></label>}
            <Button type="button" size="sm" variant="brand" onClick={() => void validatePersistedImport()} disabled={actionBusy || persistedIssues.some((issue) => issue.severity === "bloquant" || (issue.severity === "a_verifier" && !issue.acknowledged_at)) || (replaceExisting && replacementReason.trim().length < 10)}>{actionBusy ? "Validation…" : "Valider cette balance"}</Button>
          </div>}
          {persistedStatus === "valide" && <p className="text-sm font-medium text-emerald-700">Cette version est déjà validée et conservée dans l’historique.</p>}
        </div>}
      </Panel>
      <Panel title="1. Sélectionner une balance Excel ou CSV" icon={<FileSpreadsheet className="h-5 w-5 text-primary" />}>
        <div className="rounded-xl border border-dashed bg-muted/20 p-6 text-center">
          <Upload className="mx-auto h-8 w-8 text-primary" />
          <p className="mt-3 font-semibold text-navy">Déposez votre balance ou sélectionnez un fichier</p>
          <p className="mt-1 text-xs text-muted-foreground">Excel .xlsx ou CSV · 10 Mo maximum · 20 000 lignes maximum</p>
          <input className="mx-auto mt-4 block max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-4 file:py-2 file:font-semibold file:text-primary-foreground" type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={onFileChange} disabled={busy} />
          {fileName && <p className="mt-3 text-sm font-medium text-foreground">{fileName}</p>}
        </div>
      </Panel>

      {inspection && (
        <Panel title="2. Vérifier la structure et les colonnes" icon={<FileSpreadsheet className="h-5 w-5 text-primary" />}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm"><span className="font-medium">Feuille / données</span><select className="h-10 w-full rounded-md border bg-background px-3" value={sheetName} onChange={(e) => changeSheet(e.target.value)}>{inspection.sheetNames.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
            <label className="space-y-1 text-sm"><span className="font-medium">Ligne des en-têtes</span><select className="h-10 w-full rounded-md border bg-background px-3" value={headerRow} onChange={(e) => { setHeaderRow(Number(e.target.value)); setResult(null); }}>{(sheet?.preview ?? []).map((_, index) => <option key={index} value={index}>Ligne {index + 1}</option>)}</select></label>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {fields.map((field) => (
              <label key={field.key} className="space-y-1 text-sm">
                <span className="font-medium">{field.label}{field.required ? " *" : " (facultatif)"}</span>
                <select className="h-10 w-full rounded-md border bg-background px-3" value={mapping[field.key] === undefined ? "" : String(mapping[field.key])} onChange={(e) => { setMapping((current) => ({ ...current, [field.key]: e.target.value === "" ? undefined : Number(e.target.value) })); setResult(null); }}>
                  <option value="">Non associé</option>
                  {headers.map((header, index) => {
                    const usedByAnotherField = fields.some((otherField) => otherField.key !== field.key && mapping[otherField.key] === index);
                    return <option key={index} value={index} disabled={usedByAnotherField}>{header || `Colonne ${index + 1}`}{usedByAnotherField ? " · déjà utilisée" : ""}</option>;
                  })}
                </select>
              </label>
            ))}
          </div>
          <div className="mt-5 overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[560px] text-left text-xs">
              <tbody>{(sheet?.preview ?? []).slice(headerRow, headerRow + 5).map((row, rowIndex) => <tr key={rowIndex} className="border-b last:border-0">{row.map((value, colIndex) => <td key={colIndex} className="max-w-48 truncate px-3 py-2">{String(value ?? "Non renseigné")}</td>)}</tr>)}</tbody>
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
            {Object.entries(result.totals).map(([key, value]) => <div key={key} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{fields.find((field) => field.key === key)?.label}</p><p className="font-semibold tabular-nums">{value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} {ws.activeCompany?.currency ?? "XOF"}</p></div>)}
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
                <div className="flex h-10 items-center rounded-md border bg-muted/30 px-3 text-sm font-medium">Balance mensuelle périodique</div>
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Mois de la période</span>
                <select disabled={!!persistedImportId} className="h-10 w-full rounded-md border bg-background px-3" value={String(periodMonths)} onChange={(event) => { setPeriodMonths(Number(event.target.value)); setAnalysisConfirmed(false); }}>
                  {periodMonthOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <p className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground sm:col-span-2">Période qui sera enregistrée : {getSelectedPeriod().period_start} → {getSelectedPeriod().period_end}.</p>
              <p className="rounded-lg border border-primary/15 bg-primary/5 p-3 text-xs leading-5 text-muted-foreground sm:col-span-2">FISFIN accepte uniquement les balances mensuelles périodiques : les soldes de clôture alimentent le bilan et les mouvements du seul mois alimentent le compte de résultat. La balance doit être équilibrée à la clôture. Les mouvements des comptes 6 et 7 doivent correspondre au mois sélectionné, et non au cumul depuis le début de l’exercice.</p>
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
                            {mappableVariables.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.label}</option>)}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <div className="space-y-2"><label className="flex items-center gap-2"><input type="checkbox" checked={excluded} onChange={(event) => setLineExcluded(line.source_row, event.target.checked)} /><span>Exclure</span></label>{excluded && <input aria-label="Motif d’exclusion" className="h-8 w-64 rounded-md border bg-background px-2" placeholder="Motif obligatoire (10–500 caractères)" value={exclusionReasons[line.source_row] ?? ""} onChange={(event) => { setExclusionReasons((current) => ({ ...current, [line.source_row]: event.target.value })); invalidatePersistedAnalysis(); }} />}</div>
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
            <section className="space-y-3 rounded-xl border border-amber-300/70 bg-amber-50/30 p-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Complétude de la balance</h3>
                <p className="text-xs text-muted-foreground">
                  {missingDirectVariables.length > 0
                    ? `${missingDirectVariables.length} poste(s) SYSCOHADA ne sont alimentés par aucune ligne de ce fichier.`
                    : "Tous les postes importables sont alimentés par les comptes affectés."}
                  {" "}FISFIN ne peut les considérer à zéro que si le fichier contient l'intégralité de la balance mensuelle.
                </p>
              </div>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border bg-background p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0"
                  checked={completenessConfirmed}
                  disabled={missingDirectVariables.length === 0}
                  onChange={(event) => {
                    const missingIds = missingDirectVariables.map((item) => item.id);
                    setStructurallyAbsentVariables(event.target.checked ? missingIds : []);
                    invalidatePersistedAnalysis();
                  }}
                />
                <span className="space-y-1">
                  <strong className="block">Je confirme que ce fichier représente toute la balance comptable de la période.</strong>
                  <span className="block text-xs text-muted-foreground">
                    {missingDirectVariables.length > 0
                      ? `Les ${missingDirectVariables.length} postes non présents seront traités à zéro. Cette confirmation est obligatoire pour calculer les sous-totaux et contrôler l'équilibre du bilan. Les postes concernés resteront identifiés comme absents dans l'analyse.`
                      : "Aucun poste importable n'est manquant."}
                  </span>
                </span>
              </label>
              {missingDirectVariables.length > 0 && structurallyAbsentVariables.length === 0 && (
                <p className="text-xs font-medium text-amber-800">Action requise : confirme la complétude uniquement si aucune ligne ni classe de comptes ne manque dans le fichier.</p>
              )}
            </section>
            {derivedVariables && derivedVariables.assumedAbsentIds.length > 0 && <p className="rounded-lg border border-amber-300/70 bg-amber-50/40 p-3 text-xs text-amber-900">Réserve : {derivedVariables.assumedAbsentIds.length} poste(s) déclaré(s) absent(s). Les indicateurs calculés sont marqués « à vérifier ».</p>}
            <div className="space-y-3 rounded-xl border p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold">Enregistrement sécurisé dans FISFIN</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Le fichier original sera stocké dans un espace privé. Le serveur le relira, recalculera son empreinte SHA-256 et enregistrera les lignes et anomalies.</p>
                </div>
                <Button type="button" variant="brand" onClick={saveAndProcess} disabled={persisting || !aggregation?.readyToCalculate || !fileBuffer}>
                  {persisting ? "Enregistrement et contrôle…" : persistedImportId ? "Relancer le contrôle serveur" : "Enregistrer et contrôler sur serveur"}
                </Button>
                {persistError && <p role="alert" className="w-full text-xs text-destructive">{persistError}</p>}
                {persistedImportId && persistedStatus === null && !persisting && sourceUploaded && <p role="status" className="w-full text-xs text-amber-700">Le fichier est téléversé, mais le contrôle serveur n'a pas encore abouti. Vous pouvez relancer le contrôle sans retéléverser le fichier.</p>}
              </div>
              {persistedImportId && <div className="space-y-3 rounded-lg bg-muted/30 p-3 text-sm">
                <p><strong>Import :</strong> {persistedImportId.slice(0, 8)}… · <strong>État :</strong> {persistedStatus ? importStatusLabel(persistedStatus) : (sourceUploaded ? "Fichier téléversé" : "Brouillon")}</p>
                {persistedStatus === "analyse" && <>
                  <div className="space-y-2">
                    <p className="font-semibold">Anomalies relues et enregistrées par le serveur</p>
                    {persistedIssues.length === 0 ? <p className="text-xs text-muted-foreground">Aucune anomalie détectée.</p> : persistedIssues.map((issue) => <div key={issue.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background p-2">
                      <div className="min-w-0"><p className="text-xs font-medium">{issue.code} · {issue.message}</p><p className="text-[11px] text-muted-foreground">{issue.source_row ? `Ligne ${issue.source_row} · ` : ""}{severityLabel(issue.severity)}{issue.acknowledged_at ? " · confirmé" : ""}</p></div>
                      {issue.severity === "a_verifier" && !issue.acknowledged_at && <Button type="button" size="sm" variant="outline" disabled={actionBusy} onClick={() => void acknowledgePersistedIssue(issue.id)}>Confirmer</Button>}
                    </div>)}
                  </div>
                  <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={replaceExisting} onChange={(event) => setReplaceExisting(event.target.checked)} /><span>Je souhaite remplacer une balance déjà validée pour cette même période.</span></label>
                  {replaceExisting && <label className="block space-y-1 text-xs"><span>Motif obligatoire (10 à 500 caractères)</span><textarea className="min-h-20 w-full rounded-md border bg-background p-2" maxLength={500} value={replacementReason} onChange={(event) => setReplacementReason(event.target.value)} /></label>}
                  <Button type="button" variant="brand" onClick={() => void validatePersistedImport()} disabled={actionBusy || persistedIssues.some((issue) => issue.severity === "bloquant" || (issue.severity === "a_verifier" && !issue.acknowledged_at)) || (replaceExisting && replacementReason.trim().length < 10)}>{actionBusy ? "Validation…" : "Valider définitivement cette balance"}</Button>
                </>}
                {persistedStatus === "valide" && <p className="font-medium text-emerald-700">Balance validée et conservée dans l'historique des versions.</p>}
              </div>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
              <p className="text-sm">{aggregation?.readyToCalculate ? "Toutes les lignes sont affectées ou explicitement exclues. Vous pouvez lancer le calcul." : "Le calcul reste verrouillé tant qu'une ligne n'est pas affectée/exclue ou qu'une anomalie bloquante subsiste."}</p>
              <Button type="button" variant="brand" disabled={!aggregation?.readyToCalculate} onClick={() => setAnalysisConfirmed(true)}>Calculer les indicateurs financiers</Button>
            </div>
            {analysisConfirmed && indicators && (
              <div className="space-y-4 rounded-xl border p-4">
                <div>
                  <h3 className="font-semibold">5. Analyse financière calculée</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Les valeurs manquantes restent non calculables. Aucun TFT n'a été inventé et aucun exercice N-1 n'a été importé dans cette analyse.</p>
                  <p className="mt-2 rounded-md border border-amber-300/70 bg-amber-50/40 p-3 text-xs text-amber-900">Prévisualisation locale uniquement : ces résultats ne sont pas encore enregistrés et ne sont pas visibles dans la page « Analyse financière ». Pour les conserver, terminez le contrôle serveur puis validez définitivement la balance.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {Object.entries(indicators).map(([id, item]) => (
                    <div key={id} className="rounded-lg bg-muted/30 p-3">
                      <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">{getFinancialIndicatorName(id as IndicatorId)}</span><span className="text-[10px] text-muted-foreground">{financialStatusLabel(item.status)}</span></div>
                      <p className="mt-1 text-lg font-semibold tabular-nums">{typeof item.value === "number" ? item.value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : item.value ?? "Non calculable"}</p>
                      <p className="text-[11px] text-muted-foreground">{item.unit} · {getReadableFinancialFormula(id as IndicatorId)}</p>
                    </div>
                  ))}
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="space-y-2">
                    <h4 className="font-semibold">Alertes financières</h4>
                    {financialAlerts.length === 0 ? <p className="text-xs text-muted-foreground">Aucune alerte calculable sur les données disponibles.</p> : financialAlerts.map((alert) => <div key={alert.id} className="rounded-lg border p-3 text-xs"><p className="font-semibold">{alert.name}</p><p className="mt-1">{alert.message}</p><p className="mt-1 text-muted-foreground">{severityLabel(alert.severity)}</p></div>)}
                  </div>
                  <div className="space-y-2">
                    <h4 className="font-semibold">Contrôles de cohérence</h4>
                    {financialControls.filter((control) => control.status !== "ok").slice(0, 12).map((control) => <div key={control.id} className="rounded-lg border p-3 text-xs"><p className="font-semibold">{control.name}</p><p className="mt-1">{control.message}</p><p className="mt-1 text-muted-foreground">{financialStatusLabel(control.status)} · {severityLabel(control.severity)}</p></div>)}
                    <p className="text-[11px] text-muted-foreground">Les diagnostics comparatifs nécessitent un exercice N-1. Les contrôles TFT restent non applicables tant qu'un tableau des flux n'est pas fourni.</p>
                  </div>
                </div>
              </div>
            )}
          </div>
          {allIssues.length > 0 && <div className="mt-5 space-y-2"><h3 className="font-semibold">Anomalies détectées</h3>{allIssues.slice(0, 100).map((issue, index) => <div key={index} className="flex gap-2 rounded-lg border p-3 text-sm"><AlertTriangle className={issue.severity === "bloquant" ? "mt-0.5 h-4 w-4 shrink-0 text-destructive" : "mt-0.5 h-4 w-4 shrink-0 text-amber-600"} /><div><p className="font-medium">{issue.message}</p><p className="text-xs text-muted-foreground">{issue.sourceRow ? `Ligne source ${issue.sourceRow} · ` : ""}{issue.code}</p></div></div>)}</div>}
          <div className="mt-5 overflow-x-auto rounded-lg border"><table className="w-full min-w-[700px] text-left text-xs"><thead className="bg-muted/50"><tr><th className="px-3 py-2">Compte</th><th className="px-3 py-2">Intitulé</th><th className="px-3 py-2 text-right">Débit période</th><th className="px-3 py-2 text-right">Crédit période</th><th className="px-3 py-2">Ligne</th></tr></thead><tbody>{result.lines.slice(0, 100).map((line) => <tr key={line.source_row} className="border-t"><td className="px-3 py-2 font-medium">{line.account_number}</td><td className="px-3 py-2">{line.account_label ?? "Non renseigné"}</td><td className="px-3 py-2 text-right tabular-nums">{line.period_debit?.toLocaleString("fr-FR") ?? "Non renseigné"}</td><td className="px-3 py-2 text-right tabular-nums">{line.period_credit?.toLocaleString("fr-FR") ?? "Non renseigné"}</td><td className="px-3 py-2">{line.source_row}</td></tr>)}</tbody></table></div>
          <p className="mt-3 text-xs text-muted-foreground">Aperçu limité aux 100 premières lignes. Le fichier n'est enregistré qu'après votre confirmation via le contrôle serveur ci-dessus.</p>
        </Panel>
      )}
    </div>
  );
}
