import { deriveFinancialVariables, OPTIONAL_SYSCOHADA_VARIABLE_IDS, SYSCOHADA_VARIABLES } from "@/lib/accounting/syscohada-mapping";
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
  complete: boolean;
  issues: string[];
  warnings: string[];
}

/**
 * Consolide des balances qui contiennent uniquement les mouvements de leur mois.
 * Les comptes de bilan sont repris à leur dernier solde de clôture ; les postes du
 * compte de résultat sont additionnés mois par mois avant de recalculer les SIG.
 */
export function consolidateMonthlyFinancialSources(
  sources: MonthlyFinancialSource[],
  fiscalYearStart: string,
  selectedPeriodEnd: string,
): MonthlyConsolidationResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const sorted = [...sources].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  if (sorted.length === 0) {
    return { variables: {}, openingVariables: {}, openingBalancesComplete: false, derivedIds: [], assumedAbsentIds: [], durationMonths: 0, complete: false, issues: ["Aucune balance mensuelle validée n'est disponible."], warnings: [] };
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
  const monthIndex = (date: string) => {
    const parsed = parseCalendarDate(date);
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
  const startIndex = monthIndex(fiscalYearStart);
  const endIndex = monthIndex(selectedPeriodEnd);
  const expectedCount = endIndex - startIndex + 1;
  if (!Number.isInteger(expectedCount) || expectedCount < 1 || expectedCount > 12) {
    issues.push("La période cumulée dépasse les limites de l'exercice comptable.");
  }

  const selectedIndex = monthIndex(selectedPeriodEnd);
  // Une analyse arrêtée à un mois donné ne doit pas être bloquée par des imports
  // ultérieurs (brouillons, doublons ou périodes encore en contrôle).
  const relevantSources = sorted.filter((source) => {
    const index = monthIndex(source.periodEnd);
    return Number.isFinite(index) && index >= startIndex && index <= selectedIndex;
  });
  const byMonth = new Map<number, MonthlyFinancialSource>();
  for (const source of relevantSources) {
    if (source.ready === false) {
      issues.push("La balance du " + source.periodEnd.slice(0, 7) + " n'a pas passé les contrôles de recalcul et ne peut pas être utilisée pour une analyse fiable.");
    }
    if (source.ready === false) {
      for (const sourceIssue of source.sourceIssues ?? []) {
        issues.push(source.periodEnd.slice(0, 7) + " : " + sourceIssue);
      }
    }
    const index = monthIndex(source.periodEnd);
    if (byMonth.has(index)) issues.push("Plusieurs balances de référence couvrent le même mois : " + source.periodEnd.slice(0, 7) + ".");
    else byMonth.set(index, source);
    const sourceStart = parseCalendarDate(source.periodStart);
    const sourceEnd = parseCalendarDate(source.periodEnd);
    if (!sourceStart || !sourceEnd || sourceStart.day !== 1 || sourceEnd.day !== sourceEnd.daysInMonth
      || monthIndex(source.periodStart) !== index) {
      issues.push("La balance du " + source.periodEnd.slice(0, 7) + " ne couvre pas exactement un mois civil complet, du premier au dernier jour.");
    }
  }

  const selected = byMonth.get(selectedIndex);
  if (!selected) issues.push("Aucune balance validée ne couvre le mois sélectionné.");
  const expectedSources: MonthlyFinancialSource[] = [];
  for (let index = startIndex; index <= selectedIndex; index += 1) {
    const source = byMonth.get(index);
    if (!source) {
      const year = Math.floor(index / 12);
      const month = (index % 12) + 1;
      issues.push("Balance mensuelle manquante : " + String(year) + "-" + String(month).padStart(2, "0") + ".");
    } else expectedSources.push(source);
  }

  const selectedIndex = monthIndex(selectedPeriodEnd);
  const fiscalStartIndex = monthIndex(fiscalYearStart);
  const fiscalMonthNumber = selectedIndex - fiscalStartIndex + 1;
  if (!Number.isInteger(fiscalMonthNumber) || fiscalMonthNumber < 1 || fiscalMonthNumber > 12) {
    issues.push("Le mois sélectionné se situe en dehors des douze mois de l'exercice comptable.");
  }

  // Une balance FISFIN est strictement mensuelle : le compte de résultat
  // provient des mouvements du mois sélectionné, jamais d'un cumul YTD.
  // Les autres mois servent à l'historique/comparaison, pas à recalculer ce mois.
  const selectedSources = sorted.filter((source) => monthIndex(source.periodEnd) === selectedIndex);
  if (selectedSources.length === 0) {
    issues.push("Aucune balance validée ne couvre le mois sélectionné.");
  } else if (selectedSources.length > 1) {
    issues.push("Plusieurs balances de référence couvrent le même mois : " + selectedPeriodEnd.slice(0, 7) + ".");
  }

  const selected = selectedSources[0];
  if (selected) {
    const sourceStart = parseCalendarDate(selected.periodStart);
    const sourceEnd = parseCalendarDate(selected.periodEnd);
    if (!sourceStart || !sourceEnd || sourceStart.day !== 1 || sourceEnd.day !== sourceEnd.daysInMonth
      || monthIndex(selected.periodStart) !== selectedIndex) {
      issues.push("La balance du " + selected.periodEnd.slice(0, 7) + " ne couvre pas exactement un mois civil complet, du premier au dernier jour.");
    }
    if (selected.ready === false) {
      issues.push("La balance du " + selected.periodEnd.slice(0, 7) + " n'a pas passé les contrôles de recalcul et ne peut pas être utilisée pour une analyse fiable.");
      for (const sourceIssue of selected.sourceIssues ?? []) {
        issues.push(selected.periodEnd.slice(0, 7) + " : " + sourceIssue);
      }
    }
  }

  if (!selected) {
    return {
      variables: {},
      openingVariables: {},
      openingBalancesComplete: false,
      derivedIds: [],
      assumedAbsentIds: [],
      durationMonths: 1,
      complete: false,
      issues,
      warnings,
    };
  }

  const absentIds = [...new Set(selected.assumedAbsentIds ?? [])];
  const combined: Record<string, number> = {};
  for (const [id, value] of Object.entries(selected.variables)) {
    if (typeof value === "number" && Number.isFinite(value)) combined[id] = value;
  }

  // Le résultat de l'exercice (V207) est recalculé à partir des mouvements
  // des seules classes 6/7/8 du mois courant, sans reprendre un solde antérieur.
  delete combined.V207;
  const derived = deriveFinancialVariables(combined, absentIds, "periodique");

  const openingVariables: Record<string, number> = {};
  for (const [id, value] of Object.entries(selected.openingVariables ?? {})) {
    if (typeof value === "number" && Number.isFinite(value)) openingVariables[id] = value;
  }
  if (selected.openingBalancesComplete !== true) {
    warnings.push("Soldes d'ouverture incomplets : les ratios nécessitant des encours moyens sont provisoires ou non calculables.");
  }

  const complete = issues.length === 0 && derived.missingIds.length === 0;
  return {
    variables: derived.variables,
    openingVariables,
    openingBalancesComplete: selected.openingBalancesComplete === true,
    derivedIds: derived.derivedIds,
    assumedAbsentIds: derived.assumedAbsentIds,
    durationMonths: 1,
    complete,
    issues: [
      ...issues,
      ...(derived.missingIds.length ? ["Sous-totaux non reconstituables : " + derived.missingIds.join(", ") + "."] : []),
    ],
    warnings,
  };
}
