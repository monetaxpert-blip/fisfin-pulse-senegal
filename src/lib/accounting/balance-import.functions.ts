import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { countInclusiveMonths, parseBalanceWorksheet, MAX_BALANCE_FILE_BYTES, type BalanceColumnMapping } from "@/lib/accounting/balance-workbook";
import { validateBalanceControls } from "@/lib/accounting/balance-validation";
import { aggregateMappedBalanceLines, deriveFinancialVariables, SYSCOHADA_VARIABLES } from "@/lib/accounting/syscohada-mapping";
import { calculateFinancialIndicators, DERIVED_FINANCIAL_VARIABLE_IDS, FINANCIAL_ENGINE_VERSION, type FinancialIndicatorSet, type FinancialPeriod } from "@/lib/accounting/financial-engine";
import { evaluateFinancialAlerts, evaluateFinancialDiagnostics } from "@/lib/accounting/financial-insights";
import { evaluateFinancialControls } from "@/lib/accounting/financial-controls";

const clientAuth = createMiddleware({ type: "function" }).client(async ({ next }) => {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new Error("Votre session a expiré. Reconnectez-vous avant d'enregistrer la balance.");
  }
  return next({ headers: { Authorization: `Bearer ${data.session.access_token}` } });
});

const mappingSchema = z.object({
  account_number: z.number().int().min(0),
  account_label: z.number().int().min(0).optional(),
  opening_debit: z.number().int().min(0).optional(),
  opening_credit: z.number().int().min(0).optional(),
  period_debit: z.number().int().min(0).optional(),
  period_credit: z.number().int().min(0).optional(),
  closing_debit: z.number().int().min(0).optional(),
  closing_credit: z.number().int().min(0).optional(),
});

const processSchema = z.object({
  importId: z.string().uuid(),
  fileType: z.enum(["xlsx", "csv"]),
  sheetName: z.string().min(1).max(100),
  headerRow: z.number().int().min(0).max(20000),
  mapping: mappingSchema,
  excludedRows: z.array(z.number().int().positive()).max(20000),
  exclusionReasons: z.record(z.string(), z.string().max(500)),
  variableAssignments: z.record(z.string(), z.string().max(30)),
  periodType: z.literal("periodique"),
  periodMonths: z.number().int().min(1).max(12),
  structurallyAbsentVariables: z.array(z.string().max(30)).max(200),
  completenessConfirmed: z.boolean().default(false),
});

function shiftIsoDateByYears(value: string, years: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() + years);
  if (date.getUTCMonth() !== month) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const processBalanceImport = createServerFn({ method: "POST" })
  .middleware([clientAuth, requireSupabaseAuth])
  .validator(processSchema)
  .handler(async ({ data, context }) => {
    const { data: visibleImport, error: accessError } = await context.supabase
      .from("balance_imports")
      .select("id, company_id, fiscal_year_id, created_by, file_name, file_size, file_path, status, period_start, period_end, balance_type, amount_basis")
      .eq("id", data.importId)
      .single();

    if (accessError || !visibleImport) throw new Error("Import introuvable ou accès non autorisé.");
    if (visibleImport.created_by !== context.userId) throw new Error("Seul le créateur du brouillon peut lancer son analyse.");
    const storedFileType = visibleImport.file_name.toLowerCase().endsWith(".csv")
      ? "csv"
      : visibleImport.file_name.toLowerCase().endsWith(".xlsx") ? "xlsx" : null;
    if (!storedFileType || storedFileType !== data.fileType) {
      throw new Error("Le format déclaré ne correspond pas au fichier original enregistré.");
    }
    if (visibleImport.balance_type !== "mensuelle" || visibleImport.amount_basis !== "periodique" || data.periodType !== "periodique") {
      throw new Error("FISFIN accepte uniquement les balances mensuelles périodiques.");
    }
    const declaredMonthCount = countInclusiveMonths(visibleImport.period_start, visibleImport.period_end);
    if (declaredMonthCount !== 1) {
      throw new Error("La période enregistrée doit couvrir un seul mois comptable.");
    }
    const { data: fiscalYear, error: fiscalYearError } = await context.supabase
      .from("fiscal_years")
      .select("start_date, end_date")
      .eq("id", visibleImport.fiscal_year_id)
      .eq("company_id", visibleImport.company_id)
      .single();
    if (fiscalYearError || !fiscalYear) throw new Error("Impossible de vérifier l'exercice comptable de cette balance.");
    const fiscalStart = new Date(`${fiscalYear.start_date}T00:00:00.000Z`);
    const monthStart = new Date(Date.UTC(fiscalStart.getUTCFullYear(), fiscalStart.getUTCMonth() + data.periodMonths - 1, 1));
    const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0));
    const expectedStart = monthStart.toISOString().slice(0, 10) < fiscalYear.start_date
      ? fiscalYear.start_date
      : monthStart.toISOString().slice(0, 10);
    const expectedEnd = monthEnd.toISOString().slice(0, 10) > fiscalYear.end_date
      ? fiscalYear.end_date
      : monthEnd.toISOString().slice(0, 10);
    if (expectedStart > fiscalYear.end_date || expectedEnd < expectedStart) {
      throw new Error("Le mois sélectionné se situe en dehors de l'exercice comptable.");
    }
    if (visibleImport.period_start !== expectedStart || visibleImport.period_end !== expectedEnd) {
      throw new Error("Le mois sélectionné ne correspond pas aux dates enregistrées. Reprenez l'import et vérifiez le mois de la période.");
    }
    if (!["brouillon", "analyse"].includes(visibleImport.status)) throw new Error("Cet import n'est plus modifiable.");
    if (!visibleImport.file_name.toLowerCase().endsWith(`.${data.fileType}`)) {
      throw new Error("Le format déclaré ne correspond pas à l’extension du fichier source.");
    }
    if (!visibleImport.file_size || visibleImport.file_size <= 0 || visibleImport.file_size > MAX_BALANCE_FILE_BYTES) {
      throw new Error("La taille du fichier source est invalide.");
    }

    const expectedPath = `${visibleImport.company_id}/${visibleImport.id}/source.${data.fileType}`;
    if (visibleImport.file_path && visibleImport.file_path !== expectedPath) {
      throw new Error("Le chemin du fichier source ne correspond pas à cet import.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: sourceFile, error: downloadError } = await supabaseAdmin.storage.from("balances").download(expectedPath);
    if (downloadError || !sourceFile) throw new Error("Le fichier source privé est introuvable. Vérifiez le téléversement avant de relancer l'analyse.");

    if (sourceFile.size !== visibleImport.file_size || sourceFile.size > MAX_BALANCE_FILE_BYTES) {
      throw new Error("La taille du fichier stocké ne correspond pas au fichier déclaré.");
    }

    const fileBytes = new Uint8Array(await sourceFile.arrayBuffer());
    const fileHash = await sha256(fileBytes);
    const parsed = parseBalanceWorksheet(fileBytes.buffer.slice(fileBytes.byteOffset, fileBytes.byteOffset + fileBytes.byteLength), {
      sheetName: data.sheetName,
      headerRow: data.headerRow,
      mapping: data.mapping as BalanceColumnMapping,
      fileType: data.fileType,
    });

    const excluded = new Set(data.excludedRows);
    if (excluded.size !== data.excludedRows.length) throw new Error("Une ligne source ne peut être exclue qu’une seule fois.");
    const validSourceRows = new Set(parsed.lines.map((line) => line.source_row));
    for (const row of excluded) {
      if (!validSourceRows.has(row)) throw new Error(`La ligne source ${row} ne fait pas partie des lignes exploitables.`);
      const reason = (data.exclusionReasons[String(row)] ?? "").trim();
      if (reason.length < 10 || reason.length > 500) throw new Error(`Le motif d'exclusion de la ligne ${row} doit contenir entre 10 et 500 caractères.`);
    }

    const activeLines = parsed.lines.filter((line) => !excluded.has(line.source_row));
    const controlResult = validateBalanceControls(parsed.lines, data.mapping as BalanceColumnMapping, data.excludedRows);
    const activeIssues = [
      ...parsed.issues.filter((issue) => issue.sourceRow === undefined || !excluded.has(issue.sourceRow)),
      ...controlResult.issues,
    ];

    const assignments = Object.fromEntries(
      Object.entries(data.variableAssignments).map(([row, variableId]) => [Number(row), variableId]),
    );
    for (const [rowKey, variableId] of Object.entries(data.variableAssignments)) {
      const sourceRow = Number(rowKey);
      if (!Number.isInteger(sourceRow) || !validSourceRows.has(sourceRow)) {
        throw new Error(`L’affectation de la ligne source ${rowKey} ne correspond à aucune ligne du classeur.`);
      }
      const definition = SYSCOHADA_VARIABLES.find((item) => item.id === variableId);
      if (!definition || definition.statement === "TFT") {
        throw new Error(`La variable ${variableId} est inconnue ou ne peut pas être alimentée depuis une balance.`);
      }
    }
    if (new Set(data.structurallyAbsentVariables).size !== data.structurallyAbsentVariables.length) {
      throw new Error("La liste des postes déclarés absents contient des doublons.");
    }
    const mappedVariableIds = new Set(
      parsed.lines
        .filter((line) => !excluded.has(line.source_row))
        .map((line) => assignments[line.source_row])
        .filter((variableId): variableId is string => typeof variableId === "string"),
    );
    const absentVariableIds = new Set(data.structurallyAbsentVariables);
    for (const variableId of data.structurallyAbsentVariables) {
      const definition = SYSCOHADA_VARIABLES.find((item) => item.id === variableId);
      if (!definition || definition.statement === "TFT" || DERIVED_FINANCIAL_VARIABLE_IDS.has(variableId)) {
        throw new Error(`Le poste déclaré absent ${variableId} est inconnu, calculé par le moteur ou non admissible.`);
      }
      if (mappedVariableIds.has(variableId)) {
        throw new Error(`Le poste ${definition.label} est déjà alimenté par une ligne de la balance et ne peut pas être déclaré absent.`);
      }
    }
    const actualPeriodMonths = 1;
    const aggregation = aggregateMappedBalanceLines(parsed.lines, {
      mapping: data.mapping as BalanceColumnMapping,
      assignments,
      excludedSourceRows: data.excludedRows,
      exclusionReasons: Object.fromEntries(Object.entries(data.exclusionReasons).map(([row, reason]) => [Number(row), reason])),
      periodType: data.periodType,
      periodMonths: actualPeriodMonths,
      hasBlockingIssues: activeIssues.some((issue) => issue.severity === "bloquant"),
    });
    if (!aggregation.readyToCalculate) {
      const reasons = [...aggregation.issues, ...aggregation.unmappedRows.slice(0, 20).map((row) => `Ligne ${row} sans affectation SYSCOHADA ni exclusion.`)];
      throw new Error("Le serveur refuse cet import incomplet : " + reasons.slice(0, 20).join(" "));
    }

    // Une liste partielle de postes absents ne constitue jamais une confirmation
    // de complétude. Le booléen explicite du client est contrôlé côté serveur :
    // sans confirmation, aucun poste manquant n'est transformé en zéro.
    const confirmedAbsentVariableIds = data.completenessConfirmed
      ? absentVariableIds
      : new Set<string>();
    const unconfirmedMissingVariables = SYSCOHADA_VARIABLES.filter((item) =>
      item.statement !== "TFT" &&
      !DERIVED_FINANCIAL_VARIABLE_IDS.has(item.id) &&
      aggregation.variables[item.id] === undefined &&
      !confirmedAbsentVariableIds.has(item.id),
    );
    if (data.completenessConfirmed && unconfirmedMissingVariables.length > 0) {
      throw new Error(
        "La confirmation de complétude est incohérente : " +
        unconfirmedMissingVariables.map((item) => item.label).join(", ") +
        " ne sont ni alimentés par une ligne ni déclarés absents. Vérifiez le fichier et relancez le contrôle.",
      );
    }
    const completenessIssues = unconfirmedMissingVariables.length > 0
      ? [{
          import_id: visibleImport.id,
          company_id: visibleImport.company_id,
          source_row: null,
          code: "BALANCE_COMPLETENESS_UNCONFIRMED",
          severity: "bloquant" as const,
          message: `Postes SYSCOHADA non présents et non confirmés comme absents : ${unconfirmedMissingVariables.map((item) => item.label).join(", ")}. Confirmez la complétude uniquement si le fichier représente toute la balance de la période.`,
          details: JSON.parse(JSON.stringify({
            missingVariableIds: unconfirmedMissingVariables.map((item) => item.id),
          })) as NonNullable<Json>,
        }]
      : [];

    const issues = [
      ...activeIssues.map((issue) => ({
      import_id: visibleImport.id,
      company_id: visibleImport.company_id,
      source_row: issue.sourceRow ?? null,
      code: issue.code,
      severity: issue.severity,
      message: issue.message,
      details: JSON.parse(JSON.stringify(issue.details ?? {})) as NonNullable<Json>,
      })),
      ...completenessIssues,
    ];

    const storedLines = parsed.lines.map((line) => ({
      import_id: visibleImport.id,
      company_id: visibleImport.company_id,
      source_row: line.source_row,
      account_number: line.account_number,
      account_number_raw: line.account_number_raw,
      account_label: line.account_label,
      opening_debit: line.opening_debit,
      opening_credit: line.opening_credit,
      period_debit: line.period_debit,
      period_credit: line.period_credit,
      closing_debit: line.closing_debit,
      closing_credit: line.closing_credit,
      included: !excluded.has(line.source_row),
      exclusion_reason: excluded.has(line.source_row) ? data.exclusionReasons[String(line.source_row)]?.trim() ?? null : null,
      raw: line.raw,
    }));

    const contentPayload = JSON.stringify({
      sheetName: parsed.sheetName,
      headerRow: parsed.headerRow,
      mapping: data.mapping,
      lines: storedLines.map(({ import_id, company_id, ...line }) => line),
      issues,
    });
    const contentHash = await sha256(new TextEncoder().encode(contentPayload));

    // Invalidate any previous analysis before rebuilding child rows. If a request fails
    // halfway through, the import remains a draft and cannot be validated with stale hashes
    // or a partial set of lines from an earlier attempt.
    const { data: resetImport, error: resetError } = await supabaseAdmin.from("balance_imports").update({
      status: "brouillon",
      file_sha256: null,
      content_sha256: null,
      sheet_name: null,
      header_row: null,
      column_mapping: {},
      excluded_rows: [],
      parser_version: null,
      summary: {},
      analysed_at: null,
    }).eq("id", visibleImport.id)
      .eq("company_id", visibleImport.company_id)
      .in("status", ["brouillon", "analyse"])
      .select("id")
      .maybeSingle();

    if (resetError || !resetImport) throw new Error(`Impossible de sécuriser la reprise de l'analyse : ${resetError?.message ?? "l'import n'est plus modifiable."}`);

    // Reprocessing is idempotent: child rows are rebuilt while the import is still editable.
    const { error: deleteLinesError } = await supabaseAdmin.from("balance_lines").delete().eq("import_id", visibleImport.id).eq("company_id", visibleImport.company_id);
    if (deleteLinesError) throw new Error(`Impossible de préparer les lignes de l'import : ${deleteLinesError.message}`);
    const { error: deleteIssuesError } = await supabaseAdmin.from("balance_import_issues").delete().eq("import_id", visibleImport.id).eq("company_id", visibleImport.company_id);
    if (deleteIssuesError) throw new Error(`Impossible de préparer les anomalies de l'import : ${deleteIssuesError.message}`);

    for (let offset = 0; offset < storedLines.length; offset += 500) {
      const { error } = await supabaseAdmin.from("balance_lines").insert(storedLines.slice(offset, offset + 500));
      if (error) throw new Error(`Enregistrement des lignes impossible : ${error.message}`);
    }
    for (let offset = 0; offset < issues.length; offset += 500) {
      const { error } = await supabaseAdmin.from("balance_import_issues").insert(issues.slice(offset, offset + 500));
      if (error) throw new Error(`Enregistrement des anomalies impossible : ${error.message}`);
    }

    const metadata = {
      ...data.mapping,
      variableAssignments: data.variableAssignments,
      periodType: data.periodType,
      periodMonths: actualPeriodMonths,
      structurallyAbsentVariables: data.structurallyAbsentVariables,
      completenessConfirmed: data.completenessConfirmed,
    };
    const derivedVariables = deriveFinancialVariables(aggregation.variables, [...confirmedAbsentVariableIds], data.periodType);
    // Au premier mois de l'exercice, le résultat mensuel est aussi le résultat YTD.
    // Injecter ce résultat dans le bilan avant de reconstruire capitaux propres et passif :
    // deriveFinancialVariables diffère volontairement V207 pour une balance périodique.
    const yearToDateNetIncome = visibleImport.period_start === fiscalYear.start_date
      && typeof derivedVariables.variables.V342 === "number"
      ? derivedVariables.variables.V342
      : null;
    const balanceSheetPass = yearToDateNetIncome === null
      ? derivedVariables
      : deriveFinancialVariables(
          { ...derivedVariables.variables, V207: yearToDateNetIncome },
          [...confirmedAbsentVariableIds],
          data.periodType,
        );
    const balanceSheetDerivedVariables = {
      ...balanceSheetPass,
      derivedIds: [...new Set([...derivedVariables.derivedIds, ...balanceSheetPass.derivedIds])],
    };
    const openingVariables = { ...aggregation.openingVariables };
    for (const variableId of balanceSheetDerivedVariables.assumedAbsentIds) {
      if (openingVariables[variableId] === undefined) openingVariables[variableId] = 0;
    }
    const financialPeriod: FinancialPeriod = {
      variables: balanceSheetDerivedVariables.variables,
      openingVariables,
      openingBalancesComplete: aggregation.openingBalancesComplete,
      ...(aggregation.durationMonths === null ? {} : { durationMonths: aggregation.durationMonths }),
      tftProvided: false,
      structurallyAbsentVariables: balanceSheetDerivedVariables.assumedAbsentIds,
      derivedVariableIds: balanceSheetDerivedVariables.derivedIds,
      periodType: data.periodType,
      yearToDateNetIncome,
    };
    // Cherche la dernière période comparable déjà validée pour activer les calculs N-1
    // et les diagnostics comparatifs, sans mélanger des périodes de nature différente.
    const { data: previousImports, error: previousImportError } = await supabaseAdmin
      .from("balance_imports")
      .select("id, period_start, period_end, balance_type, amount_basis, column_mapping, summary")
      .eq("company_id", visibleImport.company_id)
      .eq("balance_type", "mensuelle")
      .eq("amount_basis", "periodique")
      .eq("status", "valide")
      .eq("is_reference", true)
      .lt("period_end", visibleImport.period_end)
      .order("period_end", { ascending: false })
      .limit(36);

    const currentDuration = aggregation.durationMonths ?? actualPeriodMonths;
    const comparablePrevious = (previousImports ?? []).find((item) => {
      if (item.balance_type !== visibleImport.balance_type || item.amount_basis !== visibleImport.amount_basis) return false;
      const previousMetadata = (item.column_mapping ?? {}) as Record<string, unknown>;
      if (previousMetadata["periodType"] !== data.periodType) return false;
      const previousDeclaredMonths = Number(previousMetadata["periodMonths"]);
      const computedPreviousMonths = countInclusiveMonths(item.period_start, item.period_end);
      const previousDuration = Number.isInteger(previousDeclaredMonths) && previousDeclaredMonths > 0
        ? previousDeclaredMonths
        : computedPreviousMonths ?? 0;
      if (previousDuration <= 0) return false;
      if (item.period_end >= visibleImport.period_start) return false;
      const expectedPreviousStart = shiftIsoDateByYears(visibleImport.period_start, -1);
      const expectedPreviousEnd = shiftIsoDateByYears(visibleImport.period_end, -1);
      return item.period_start === expectedPreviousStart
        && item.period_end === expectedPreviousEnd
        && previousDuration === currentDuration;
    });

    const previousSummary = comparablePrevious?.summary && typeof comparablePrevious.summary === "object"
      ? comparablePrevious.summary as Record<string, unknown>
      : null;
    const previousCandidate = previousSummary?.["financialSnapshot"] && typeof previousSummary["financialSnapshot"] === "object"
      ? previousSummary["financialSnapshot"] as {
          engineVersion?: string;
          durationMonths?: number | null;
          periodType?: "annuelle" | "cumulee" | "periodique";
          openingVariables?: Record<string, number | null | undefined>;
          openingBalancesComplete?: boolean;
          variables?: Record<string, number | null | undefined>;
          indicators?: FinancialIndicatorSet;
          ready?: boolean;
          assumedAbsentIds?: string[];
          derivedIds?: string[];
        }
      : null;
    const previousSnapshotReady = previousCandidate?.engineVersion === FINANCIAL_ENGINE_VERSION
      && previousCandidate.ready === true
      && !!previousCandidate.variables
      && !!previousCandidate.indicators;
    const previousFinancialPeriod: FinancialPeriod | undefined = previousSnapshotReady && previousCandidate?.variables
      ? {
          variables: previousCandidate.variables,
          ...(previousCandidate.openingVariables ? { openingVariables: previousCandidate.openingVariables } : {}),
          ...(previousCandidate.openingBalancesComplete === undefined ? {} : { openingBalancesComplete: previousCandidate.openingBalancesComplete }),
          ...(previousCandidate.durationMonths == null ? {} : { durationMonths: previousCandidate.durationMonths }),
          tftProvided: false,
          structurallyAbsentVariables: previousCandidate.assumedAbsentIds ?? [],
          derivedVariableIds: previousCandidate.derivedIds ?? [],
          periodType: data.periodType,
        }
      : undefined;
    const previousIndicators = previousSnapshotReady ? previousCandidate?.indicators : undefined;

    const indicators = calculateFinancialIndicators(financialPeriod, previousFinancialPeriod);
    const diagnostics = evaluateFinancialDiagnostics(financialPeriod, previousFinancialPeriod, indicators, previousIndicators);
    const alerts = evaluateFinancialAlerts(financialPeriod, previousFinancialPeriod, indicators, diagnostics);
    const financialControls = evaluateFinancialControls(financialPeriod, indicators, previousFinancialPeriod);
    // Les écarts de cohérence sont persistés comme anomalies métier :
    // une incohérence critique bloque la validation, une anomalie d'attention
    // doit être explicitement confirmée par l'utilisateur.
    const financialControlIssues = financialControls
      .filter((control) => control.status === "ecart" || (control.id === "CTRL001" && control.status === "non_calculable"))
      .map((control) => ({
        import_id: visibleImport.id,
        company_id: visibleImport.company_id,
        source_row: null,
        code: control.id,
        severity: control.severity === "critique" ? "bloquant" as const : "a_verifier" as const,
        message: control.message,
        details: JSON.parse(JSON.stringify({
          controlName: control.name,
          status: control.status,
          expected: control.expected ?? null,
          actual: control.actual ?? null,
          difference: control.difference ?? null,
        })) as NonNullable<Json>,
      }));
    if (financialControlIssues.length > 0) {
      const { error: controlIssueError } = await supabaseAdmin
        .from("balance_import_issues")
        .insert(financialControlIssues);
      if (controlIssueError) throw new Error("Impossible d'enregistrer les contrôles financiers : " + controlIssueError.message);
    }
    const blockingFinancialControls = financialControlIssues.some((issue) => issue.severity === "bloquant");
    const allPersistedIssues = [...issues, ...financialControlIssues];
    const financialSnapshot = {
      engineVersion: FINANCIAL_ENGINE_VERSION,
      calculatedAt: new Date().toISOString(),
      durationMonths: aggregation.durationMonths,
      periodType: data.periodType,
      openingVariables,
      openingBalancesComplete: aggregation.openingBalancesComplete,
      variables: balanceSheetDerivedVariables.variables,
      derivedIds: balanceSheetDerivedVariables.derivedIds,
      missingIds: balanceSheetDerivedVariables.missingIds,
      assumedAbsentIds: derivedVariables.assumedAbsentIds,
      comparisonStatus: previousImportError ? "indisponible" : previousSnapshotReady ? "compare" : comparablePrevious ? "version_precedente_incompatible" : "aucune_periode_comparable",
      comparisonPeriodEnd: previousSnapshotReady ? comparablePrevious?.period_end ?? null : null,
      indicators,
      diagnostics,
      alerts,
      controls: financialControls,
      ready: aggregation.readyToCalculate && completenessIssues.length === 0 && !blockingFinancialControls && balanceSheetDerivedVariables.missingIds.length === 0,
      issues: [
        ...aggregation.issues,
        ...completenessIssues.map((issue) => issue.message),
        ...(balanceSheetDerivedVariables.missingIds.length > 0 ? ["Le résultat cumulé de l’exercice (compte 12) ou un sous-total de bilan nécessaire est absent ; les indicateurs dépendants restent masqués."] : []),
        ...financialControlIssues.map((issue) => issue.message),
      ],
    };

    const summary = {
      rowsSeen: parsed.rowsSeen,
      importedLines: storedLines.length,
      includedLines: activeLines.length,
      excludedLines: storedLines.length - activeLines.length,
      blockingIssues: allPersistedIssues.filter((issue) => issue.severity === "bloquant").length,
      reviewIssues: allPersistedIssues.filter((issue) => issue.severity === "a_verifier").length,
      warningIssues: allPersistedIssues.filter((issue) => issue.severity === "avertissement").length,
      mappedRows: Object.keys(assignments).length,
      unmappedRows: aggregation.unmappedRows.length,
      durationMonths: aggregation.durationMonths,
      totals: parsed.totals,
      parserVersion: "fisfin-balance-parser-1.1.0",
      financialSnapshot,
    };

    const { data: updatedImport, error: updateError } = await supabaseAdmin.from("balance_imports").update({
      file_path: expectedPath,
      file_sha256: fileHash,
      content_sha256: contentHash,
      sheet_name: parsed.sheetName,
      header_row: parsed.headerRow,
      column_mapping: metadata,
      excluded_rows: data.excludedRows.map((row) => ({ source_row: row, reason: data.exclusionReasons[String(row)]?.trim() ?? "" })),
      parser_version: "fisfin-balance-parser-1.1.0",
      summary: JSON.parse(JSON.stringify(summary)) as NonNullable<Json>,
      analysed_at: new Date().toISOString(),
      status: "analyse",
    }).eq("id", visibleImport.id)
      .eq("company_id", visibleImport.company_id)
      .eq("status", "brouillon")
      .select("id")
      .maybeSingle();

    if (updateError || !updatedImport) throw new Error(`L'analyse a été calculée mais son état n'a pas pu être enregistré : ${updateError?.message ?? "l'état de l'import a changé entre-temps."}`);

    const { data: persistedIssues, error: readIssuesError } = await context.supabase
      .from("balance_import_issues")
      .select("id, code, severity, message, source_row, acknowledged_at")
      .eq("import_id", visibleImport.id)
      .order("created_at", { ascending: true });

    if (readIssuesError) throw new Error("L'analyse est enregistrée, mais la liste des anomalies n'a pas pu être relue.");

    return {
      importId: visibleImport.id,
      status: "analyse" as const,
      fileSha256: fileHash,
      contentSha256: contentHash,
      summary,
      issues: persistedIssues ?? [],
    };
  });
