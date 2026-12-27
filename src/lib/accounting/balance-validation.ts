import type {
  BalanceColumnMapping,
  BalanceImportIssue,
  BalanceLineDraft,
} from "./balance-workbook";

export interface BalanceControlResult {
  issues: BalanceImportIssue[];
  checkedLines: number;
  excludedLines: number;
}

const AMOUNT_FIELDS = [
  "opening_debit",
  "opening_credit",
  "period_debit",
  "period_credit",
  "closing_debit",
  "closing_credit",
] as const;

type AmountField = (typeof AMOUNT_FIELDS)[number];

function roundToCent(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function differenceSeverity(difference: number): BalanceImportIssue["severity"] | null {
  const absolute = Math.abs(roundToCent(difference));
  if (absolute === 0) return null;
  // La tolérance < 1 FCFA est une proposition du référentiel : elle reste visible
  // comme "à vérifier" et ne permet jamais de valider silencieusement la balance.
  return absolute < 1 ? "a_verifier" : "bloquant";
}

function issue(
  code: string,
  severity: BalanceImportIssue["severity"],
  message: string,
  details?: Record<string, unknown>,
): BalanceImportIssue {
  return { code, severity, message, ...(details ? { details } : {}) };
}

function hasColumns(mapping: BalanceColumnMapping, ...fields: AmountField[]): boolean {
  return fields.every((field) => mapping[field] !== undefined);
}

function net(line: BalanceLineDraft, debit: AmountField, credit: AmountField): number | null {
  const debitValue = line[debit];
  const creditValue = line[credit];
  if (debitValue === null || creditValue === null) return null;
  return roundToCent(debitValue - creditValue);
}

/**
 * Contrôles arithmétiques indépendants du référentiel SYSCOHADA.
 * Les colonnes absentes ou les cellules vides ne sont jamais assimilées à zéro.
 * Les lignes de regroupement ne sont jamais exclues automatiquement.
 */
export function validateBalanceControls(
  lines: BalanceLineDraft[],
  mapping: BalanceColumnMapping,
  excludedSourceRows: number[] = [],
): BalanceControlResult {
  const excluded = new Set(excludedSourceRows);
  // Une exclusion retire une ligne du mapping financier, pas de la balance source.
  // Toutes les écritures comptables restent dans les contrôles débit/crédit et ouverture-clôture.
  const activeLines = lines;
  const issues: BalanceImportIssue[] = [];

  if (excludedSourceRows.length > 0) {
    issues.push(issue(
      "EXCLUDED_ROWS",
      "avertissement",
      `${excludedSourceRows.length} ligne(s) ont été explicitement exclues du mapping financier. Elles restent incluses dans les contrôles arithmétiques de la balance.`,
      { sourceRows: [...excluded].sort((a, b) => a - b) },
    ));
  }

  let checkedLines = 0;
  let l02Candidates = 0;
  let l01Failures = 0;
  let l02Matches = 0;

  for (const line of activeLines) {
    checkedLines += 1;
    const amounts = AMOUNT_FIELDS.map((field) => line[field]);

    if (amounts.every((value) => value === null)) {
      issues.push({
        ...issue("N15", "avertissement", "Ligne de compte sans aucun montant."),
        sourceRow: line.source_row,
      });
    }
    if (!line.account_label) {
      issues.push({
        ...issue("N16", "avertissement", "Intitulé du compte absent."),
        sourceRow: line.source_row,
      });
    }

    for (const field of AMOUNT_FIELDS) {
      const value = line[field];
      if (value === null) continue;
      if (value < 0) {
        issues.push({
          ...issue("N13", "bloquant", `Montant négatif dans la colonne ${field}. Une colonne Débit ou Crédit doit contenir un montant positif ou nul.`, { field, value }),
          sourceRow: line.source_row,
        });
      }
      if (Math.abs(value - roundToCent(value)) > 0.000001) {
        issues.push({
          ...issue("N11", "a_verifier", `Plus de deux décimales significatives dans ${field}.`, { field, value }),
          sourceRow: line.source_row,
        });
      } else if (!Number.isInteger(value)) {
        issues.push({
          ...issue("N12", "avertissement", `Montant décimal détecté dans une balance exprimée en FCFA (${field}).`, { field, value }),
          sourceRow: line.source_row,
        });
      }
    }

    if (
      line.closing_debit !== null &&
      line.closing_credit !== null &&
      line.closing_debit > 0 &&
      line.closing_credit > 0
    ) {
      issues.push({
        ...issue("N14", "avertissement", "Le solde de clôture est à la fois débiteur et créditeur sur la même ligne."),
        sourceRow: line.source_row,
      });
    }

    if (hasColumns(mapping, "opening_debit", "opening_credit", "period_debit", "period_credit", "closing_debit", "closing_credit")) {
      const openingNet = net(line, "opening_debit", "opening_credit");
      const movementNet = net(line, "period_debit", "period_credit");
      const closingNet = net(line, "closing_debit", "closing_credit");

      if (openingNet !== null && movementNet !== null && closingNet !== null) {
        const expectedClosing = roundToCent(openingNet + movementNet);
        const difference = roundToCent(expectedClosing - closingNet);
        if (difference !== 0) {
          l01Failures += 1;
          if (roundToCent(movementNet - closingNet) === 0) l02Matches += 1;
          l02Candidates += 1;
          issues.push({
            ...issue(
              "L01",
              "bloquant",
              "Le solde de clôture ne correspond pas au solde d'ouverture augmenté des mouvements.",
              { openingNet, movementNet, closingNet, difference },
            ),
            sourceRow: line.source_row,
          });
        }
      }
    }
  }

  // N07 : détection indicative d'un compte parent et de ses sous-comptes.
  const accountNumbers = activeLines.map((line) => line.account_number);
  const accountSet = new Set(accountNumbers);
  for (const account of accountSet) {
    const children = [...accountSet].filter((candidate) => candidate.length > account.length && candidate.startsWith(account));
    if (children.length > 0) {
      const source = activeLines.find((line) => line.account_number === account);
      issues.push({
        ...issue(
          "N07",
          "a_verifier",
          `Le compte ${account} coexiste avec ${children.length} sous-compte(s). Vérifiez qu'il ne s'agit pas d'une ligne de regroupement à exclure pour éviter un double comptage.`,
          { accountNumber: account, childAccounts: children },
        ),
        ...(source ? { sourceRow: source.source_row } : {}),
      });
    }
  }

  // L02 ne neutralise L01 que si toutes les lignes en écart suivent cette convention.
  if (l01Failures > 0 && l02Matches === l01Failures && l02Candidates === l01Failures) {
    for (let index = issues.length - 1; index >= 0; index -= 1) {
      if (issues[index]?.code === "L01") issues.splice(index, 1);
    }
    issues.push(issue(
      "L02",
      "a_verifier",
      "Les mouvements semblent déjà inclure les à-nouveaux : déclarez la convention du logiciel source avant validation.",
      { affectedLines: l02Matches },
    ));
  }

  const checkTotals = (
    debitField: AmountField,
    creditField: AmountField,
    code: "T01" | "T02" | "T03",
    label: string,
  ) => {
    if (!hasColumns(mapping, debitField, creditField)) return;

    if (activeLines.length === 0) {
      issues.push(issue(
        `${code}_NO_INCLUDED_LINES`,
        "a_verifier",
        `Contrôle ${label.toLowerCase()} impossible : aucune ligne n'est incluse dans le périmètre.`,
        { debitField, creditField },
      ));
      return;
    }

    // A mapped column with blank/invalid cells is not evidence of a zero amount.
    // Do not publish a balanced/unbalanced total when any included line is incomplete.
    const incompleteRows = activeLines
      .filter((line) => line[debitField] === null || line[creditField] === null)
      .map((line) => line.source_row);
    if (incompleteRows.length > 0) {
      issues.push(issue(
        `${code}_INCOMPLETE`,
        "a_verifier",
        `Contrôle ${label.toLowerCase()} impossible : ${incompleteRows.length} ligne(s) comportent un montant vide ou invalide. Complétez ou excluez explicitement ces lignes avant validation.`,
        { sourceRows: incompleteRows, debitField, creditField },
      ));
      return;
    }

    const debit = activeLines.reduce((sum, line) => sum + (line[debitField] as number), 0);
    const credit = activeLines.reduce((sum, line) => sum + (line[creditField] as number), 0);
    const difference = roundToCent(debit - credit);
    const severity = differenceSeverity(difference);
    if (severity) {
      issues.push(issue(
        code,
        severity,
        `${label} déséquilibrés : écart de ${Math.abs(difference).toLocaleString("fr-FR")} FCFA.`,
        { debit: roundToCent(debit), credit: roundToCent(credit), difference },
      ));
    }
  };

  checkTotals("period_debit", "period_credit", "T01", "Les mouvements");
  checkTotals("closing_debit", "closing_credit", "T02", "Les soldes de clôture");
  checkTotals("opening_debit", "opening_credit", "T03", "Les soldes d'ouverture");

  return { issues, checkedLines, excludedLines: lines.filter((line) => excluded.has(line.source_row)).length };
}
