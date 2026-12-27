import {
  deriveFinancialVariables,
  OPTIONAL_SYSCOHADA_VARIABLE_IDS,
  SYSCOHADA_VARIABLES,
} from "@/lib/accounting/syscohada-mapping";
import { DERIVED_FINANCIAL_VARIABLE_IDS } from "@/lib/accounting/financial-engine";

export interface MonthlyFinancialSource {
  periodStart: string;
  periodEnd: string;
  variables: Record<string, number>;
  openingVariables: Record<string, number>;
  openingBalancesComplete?: boolean;
  assumedAbsentIds?: string[];
  ready?: boolean;
  sourceIssues?: string[];
}

export interface MonthlyConsolidationResult {
  variables: Record<string, number>;
  openingVariables: Record<string, number>;
  openingBalancesComplete: boolean;
  derivedIds: string[];
  assumedAbsentIds: string[];
  durationMonths: number;
  yearToDateNetIncome: number | null;
  complete: boolean;
  issues: string[];
  warnings: string[];
}

/**
 * Construit une analyse mensuelle sans mélanger les périodes :
 * - les postes du compte de résultat et la CAF proviennent du seul mois sélectionné ;
 * - les soldes du bilan proviennent de la clôture du mois sélectionné ;
 * - seul le résultat net porté aux capitaux propres (V207) est reconstitué en cumul
 *   depuis l'ouverture de l'exercice, car il représente le résultat acquis à date.
 * Le cumul YTD exige une source validée pour chaque mois écoulé de l'exercice.
 */
export function consolidateMonthlyFinancialSources(
  sources: MonthlyFinancialSource[],
  fiscalYearStart: string,
  selectedPeriodEnd: string,
): MonthlyConsolidationResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const emptyResult = (): MonthlyConsolidationResult => ({
    variables: {},
    openingVariables: {},
    openingBalancesComplete: false,
    derivedIds: [],
    assumedAbsentIds: [],
    durationMonths: 1,
    yearToDateNetIncome: null,
    complete: false,
    issues,
    warnings,
  });
  if (sources.length === 0) {
    issues.push("Aucune balance mensuelle validée n'est disponible.");
    return emptyResult();
  }

  const parseCalendarDate = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1) return null;
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() + 1 !== month || parsed.getUTCDate() !== day) return null;
    return { year, month, day, daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate() };
  };
  const monthIndex = (value: string) => {
    const parsed = parseCalendarDate(value);
    return parsed ? parsed.year * 12 + parsed.month - 1 : Number.NaN;
  };

  const fiscalStart = parseCalendarDate(fiscalYearStart);
  const selectedEnd = parseCalendarDate(selectedPeriodEnd);
  if (!fiscalStart || fiscalStart.day !== 1) {
    issues.push("La date de début d'exercice doit correspondre au premier jour d'un mois civil.");
  }
  if (!selectedEnd || selectedEnd.day !== selectedEnd.daysInMonth) {
    issues.push("La date de fin sélectionnée doit correspondre au dernier jour d'un mois civil.");
  }

  const fiscalStartIndex = monthIndex(fiscalYearStart);
  const selectedIndex = monthIndex(selectedPeriodEnd);
  const expectedCount = selectedIndex - fiscalStartIndex + 1;
  if (!Number.isInteger(expectedCount) || expectedCount < 1 || expectedCount > 12) {
    issues.push("Le mois sélectionné se situe en dehors des douze mois de l'exercice comptable.");
  }

  const relevantSources = sources
    .filter((source) => {
      const index = monthIndex(source.periodEnd);
      return Number.isFinite(index) && index >= fiscalStartIndex && index <= selectedIndex;
    })
    .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));

  const byMonth = new Map<number, MonthlyFinancialSource>();
  for (const source of relevantSources) {
    const index = monthIndex(source.periodEnd);
    if (byMonth.has(index)) {
      issues.push("Plusieurs balances de référence couvrent le même mois : " + source.periodEnd.slice(0, 7) + ".");
      continue;
    }
    byMonth.set(index, source);

    const sourceStart = parseCalendarDate(source.periodStart);
    const sourceEnd = parseCalendarDate(source.periodEnd);
    if (!sourceStart || !sourceEnd || sourceStart.day !== 1 || sourceEnd.day !== sourceEnd.daysInMonth
      || monthIndex(source.periodStart) !== index) {
      issues.push("La balance du " + source.periodEnd.slice(0, 7) + " ne couvre pas exactement un mois civil complet, du premier au dernier jour.");
    }
    if (source.ready === false) {
      issues.push("La balance du " + source.periodEnd.slice(0, 7) + " n'a pas passé les contrôles de recalcul et ne peut pas être utilisée pour une analyse fiable.");
      for (const sourceIssue of source.sourceIssues ?? []) {
        issues.push(source.periodEnd.slice(0, 7) + " : " + sourceIssue);
      }
    }
  }

  const expectedSources: MonthlyFinancialSource[] = [];
  if (Number.isInteger(expectedCount) && expectedCount >= 1 && expectedCount <= 12) {
    for (let index = fiscalStartIndex; index <= selectedIndex; index += 1) {
      const source = byMonth.get(index);
      if (!source) {
        const year = Math.floor(index / 12);
        const month = (index % 12) + 1;
        issues.push("Balance mensuelle validée manquante : " + String(year) + "-" + String(month).padStart(2, "0") + ".");
      } else {
        expectedSources.push(source);
      }
    }
  }

  const selected = byMonth.get(selectedIndex);
  if (!selected) {
    issues.push("Aucune balance validée ne couvre le mois sélectionné.");
    return emptyResult();
  }

  const incomeStatementIds = SYSCOHADA_VARIABLES
    .filter((item) => item.statement === "Compte de résultat")
    .map((item) => item.id);
  // Certains sous-totaux calculés (SIG et résultat net) ne sont pas des postes
  // importables du dictionnaire ; ils doivent néanmoins être remplacés par leur
  // valeur mensuelle après la reconstitution YTD du bilan.
  const monthlyDerivedIncomeIds = ["V304", "V310", "V311", "V321", "V323", "V327", "V333", "V334", "V339", "V342"];
  const monthlyIncomeIds = [...new Set([...incomeStatementIds, ...monthlyDerivedIncomeIds])];
  const directIncomeIds = incomeStatementIds.filter((id) => !DERIVED_FINANCIAL_VARIABLE_IDS.has(id));
  const directIncomeSet = new Set(directIncomeIds);

  // Résultat du seul mois : on repart des postes directs, sans reprendre les anciens sous-totaux.
  const monthlyInput = Object.fromEntries(
    Object.entries(selected.variables).filter(([id, value]) =>
      !DERIVED_FINANCIAL_VARIABLE_IDS.has(id) && Number.isFinite(value),
    ),
  );
  const monthlyDerived = deriveFinancialVariables(monthlyInput, selected.assumedAbsentIds ?? [], "periodique");

  // Résultat cumulé nécessaire au bilan : additionner uniquement les mouvements 6/7/8
  // de chaque mois écoulé. Un mois manquant ou un poste non expliqué interdit le contrôle.
  const ytdIncomeVariables: Record<string, number> = {};
  const ytdAssumedAbsent = new Set<string>();
  let ytdInputsComplete = expectedSources.length === expectedCount && issues.length === 0;

  for (const id of directIncomeIds) {
    let total = 0;
    let hasValue = false;
    let hasAssumedAbsence = false;
    for (const source of expectedSources) {
      const value = source.variables[id];
      if (typeof value === "number" && Number.isFinite(value)) {
        total += value;
        hasValue = true;
      } else if ((source.assumedAbsentIds ?? []).includes(id)) {
        hasAssumedAbsence = true;
      } else if (OPTIONAL_SYSCOHADA_VARIABLE_IDS.has(id)) {
        hasAssumedAbsence = true;
      } else {
        ytdInputsComplete = false;
        issues.push(id + " est absent de la balance " + source.periodEnd.slice(0, 7) + " sans confirmation d'absence structurelle.");
      }
    }
    if (hasValue || hasAssumedAbsence) ytdIncomeVariables[id] = total;
    if (hasAssumedAbsence) ytdAssumedAbsent.add(id);
  }

  const selectedBalanceInputs = Object.fromEntries(
    Object.entries(selected.variables).filter(([id, value]) =>
      !DERIVED_FINANCIAL_VARIABLE_IDS.has(id) && !directIncomeSet.has(id) && Number.isFinite(value),
    ),
  );
  const ytdInput = { ...selectedBalanceInputs, ...ytdIncomeVariables };
  const ytdAbsentIds = [...new Set([...(selected.assumedAbsentIds ?? []), ...ytdAssumedAbsent])];
  const ytdDerived = deriveFinancialVariables(ytdInput, ytdAbsentIds, "cumulee");
  const ytdNetIncome = ytdInputsComplete && typeof ytdDerived.variables.V342 === "number"
    && Number.isFinite(ytdDerived.variables.V342)
    ? ytdDerived.variables.V342
    : null;

  // Les soldes d'ouverture du bilan doivent inclure le résultat YTD antérieur.
  // Le compte 13 est exclu du mapping direct, mais son ouverture est reconstruite
  // à partir des mouvements des mois précédents.
  const previousSources = expectedSources.slice(0, -1);
  let openingYtdNetIncome: number | null = expectedCount === 1 ? 0 : null;
  const openingYtdAssumedAbsent = new Set<string>();
  let openingDerived: ReturnType<typeof deriveFinancialVariables> | null = null;
  const openingBalanceInputs = Object.fromEntries(
    Object.entries(selected.openingVariables ?? {}).filter(([id, value]) =>
      !DERIVED_FINANCIAL_VARIABLE_IDS.has(id) && !directIncomeSet.has(id)
      && typeof value === "number" && Number.isFinite(value),
    ),
  );

  if (expectedCount === 1 && expectedSources.length === 1 && issues.length === 0) {
    openingDerived = deriveFinancialVariables(
      { ...openingBalanceInputs, V207: 0 },
      selected.assumedAbsentIds ?? [],
      "cumulee",
    );
  } else if (expectedCount > 1 && previousSources.length === expectedCount - 1 && issues.length === 0) {
    const previousIncomeVariables: Record<string, number> = {};
    let previousInputsComplete = true;
    for (const id of directIncomeIds) {
      let total = 0;
      let hasValue = false;
      let hasAssumedAbsence = false;
      for (const source of previousSources) {
        const value = source.variables[id];
        if (typeof value === "number" && Number.isFinite(value)) {
          total += value;
          hasValue = true;
        } else if ((source.assumedAbsentIds ?? []).includes(id) || OPTIONAL_SYSCOHADA_VARIABLE_IDS.has(id)) {
          hasAssumedAbsence = true;
        } else {
          previousInputsComplete = false;
        }
      }
      if (hasValue || hasAssumedAbsence) previousIncomeVariables[id] = total;
      if (hasAssumedAbsence) openingYtdAssumedAbsent.add(id);
    }

    if (previousInputsComplete) {
      const previousDerived = deriveFinancialVariables(
        { ...openingBalanceInputs, ...previousIncomeVariables },
        [...new Set([...(selected.assumedAbsentIds ?? []), ...openingYtdAssumedAbsent])],
        "cumulee",
      );
      if (typeof previousDerived.variables.V342 === "number" && Number.isFinite(previousDerived.variables.V342)) {
        openingYtdNetIncome = previousDerived.variables.V342;
        openingDerived = previousDerived;
      }
    }
  }

  if (openingDerived && openingYtdNetIncome !== null) {
    openingDerived.variables.V207 = openingYtdNetIncome;
  }

  // Le bilan reprend les postes de clôture sélectionnés et le résultat YTD.
  // Le compte de résultat et la CAF affichés restent strictement mensuels.
  const variables: Record<string, number> = { ...ytdDerived.variables };
  for (const id of incomeStatementIds) {
    const value = monthlyDerived.variables[id];
    if (typeof value === "number" && Number.isFinite(value)) variables[id] = value;
    else delete variables[id];
  }
  if (typeof monthlyDerived.variables.V401 === "number" && Number.isFinite(monthlyDerived.variables.V401)) {
    variables.V401 = monthlyDerived.variables.V401;
  } else {
    delete variables.V401;
  }

  if (ytdNetIncome === null) {
    delete variables.V207;
    delete variables.V210;
    delete variables.V215;
    delete variables.V226;
  } else {
    variables.V207 = ytdNetIncome;
  }

  const deferredMonthlyMissing = new Set(["V207", "V210", "V215", "V226"]);
  const monthlyMissing = monthlyDerived.missingIds.filter((id) => !deferredMonthlyMissing.has(id));
  if (monthlyMissing.length > 0) {
    issues.push("Sous-totaux mensuels non reconstituables : " + monthlyMissing.join(", ") + ".");
  }
  const ytdMissing = ytdDerived.missingIds.filter((id) => id !== "V207" || ytdNetIncome === null);
  if (ytdMissing.length > 0) {
    issues.push("Sous-totaux nécessaires au bilan non reconstituables : " + ytdMissing.join(", ") + ".");
  }
  if (ytdNetIncome === null && !issues.some((issue) => issue.includes("Balance mensuelle validée manquante"))) {
    issues.push("Le résultat net cumulé ne peut pas être reconstitué à partir des mouvements mensuels disponibles.");
  }

  const openingVariables: Record<string, number> = {};
  const openingSource = openingDerived?.variables ?? selected.openingVariables ?? {};
  for (const [id, value] of Object.entries(openingSource)) {
    if (typeof value === "number" && Number.isFinite(value)) openingVariables[id] = value;
  }
  const requiredOpeningBalanceIds = new Set([
    "V107", "V109", "V117", "V121", "V123", "V210", "V214", "V215", "V221", "V224", "V226",
  ]);
  const openingMissing = openingDerived?.missingIds.filter((id) => requiredOpeningBalanceIds.has(id)) ?? [...requiredOpeningBalanceIds];
  const openingBalancesComplete = selected.openingBalancesComplete === true
    && openingYtdNetIncome !== null
    && openingMissing.length === 0;
  if (!openingBalancesComplete) {
    warnings.push("Soldes d'ouverture incomplets : les ratios nécessitant des encours moyens sont provisoires ou non calculables.");
  }

  const assumedAbsentIds = [...new Set([
    ...(selected.assumedAbsentIds ?? []),
    ...ytdAssumedAbsent,
    ...openingYtdAssumedAbsent,
  ])];
  const derivedIds = [...new Set([...monthlyDerived.derivedIds, ...ytdDerived.derivedIds])];
  const complete = issues.length === 0 && ytdNetIncome !== null;
  return {
    variables,
    openingVariables,
    openingBalancesComplete,
    derivedIds,
    assumedAbsentIds,
    durationMonths: 1,
    yearToDateNetIncome: ytdNetIncome,
    complete,
    issues,
    warnings,
  };
}
