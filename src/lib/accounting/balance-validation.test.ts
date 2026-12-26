import { describe, expect, it } from "vitest";
import { validateBalanceControls } from "./balance-validation";
import type { BalanceColumnMapping, BalanceLineDraft } from "./balance-workbook";

const fullMapping: BalanceColumnMapping = {
  account_number: 0,
  account_label: 1,
  opening_debit: 2,
  opening_credit: 3,
  period_debit: 4,
  period_credit: 5,
  closing_debit: 6,
  closing_credit: 7,
};

function line(
  account: string,
  values: Partial<Omit<BalanceLineDraft, "source_row" | "account_number" | "account_number_raw" | "account_label" | "raw">> = {},
  sourceRow = 2,
): BalanceLineDraft {
  return {
    source_row: sourceRow,
    account_number: account,
    account_number_raw: account,
    account_label: `Compte ${account}`,
    opening_debit: 0,
    opening_credit: 0,
    period_debit: 0,
    period_credit: 0,
    closing_debit: 0,
    closing_credit: 0,
    raw: {},
    ...values,
  };
}

describe("validateBalanceControls", () => {
  it("contrôle l'équilibre des mouvements, des soldes et de l'ouverture", () => {
    const result = validateBalanceControls([
      line("601", { period_debit: 100, closing_debit: 100 }, 2),
      line("701", { period_credit: 100, closing_credit: 100 }, 3),
    ], fullMapping);

    expect(result.issues.filter((item) => ["T01", "T02", "T03"].includes(item.code))).toHaveLength(0);
  });

  it("bloque un écart de total supérieur ou égal à 1 FCFA", () => {
    const result = validateBalanceControls([
      line("601", { period_debit: 100, closing_debit: 100 }),
      line("701", { period_credit: 90, closing_credit: 90 }, 3),
    ], fullMapping);

    expect(result.issues.find((item) => item.code === "T01")?.severity).toBe("bloquant");
    expect(result.issues.find((item) => item.code === "T02")?.severity).toBe("bloquant");
  });

  it("signale un écart inférieur à 1 FCFA comme point à vérifier", () => {
    const { opening_debit, opening_credit, ...mapping } = fullMapping;
    const result = validateBalanceControls([
      line("601", { period_debit: 100.4, closing_debit: 100.4 }),
      line("701", { period_credit: 100, closing_credit: 100 }, 3),
    ], mapping);

    expect(result.issues.find((item) => item.code === "T01")?.severity).toBe("a_verifier");
  });

  it("contrôle la cohérence ouverture + mouvements = clôture ligne par ligne", () => {
    const result = validateBalanceControls([
      line("601", {
        opening_debit: 20,
        period_debit: 30,
        closing_debit: 49,
      }),
    ], fullMapping);

    expect(result.issues.find((item) => item.code === "L01")?.severity).toBe("bloquant");
  });

  it("détecte la convention où les mouvements incluent déjà les à-nouveaux", () => {
    const result = validateBalanceControls([
      line("601", {
        opening_debit: 20,
        period_debit: 50,
        closing_debit: 50,
      }),
      line("701", {
        opening_credit: 20,
        period_credit: 60,
        closing_credit: 60,
      }, 3),
    ], fullMapping);

    expect(result.issues.some((item) => item.code === "L01")).toBe(false);
    expect(result.issues.find((item) => item.code === "L02")?.severity).toBe("a_verifier");
  });

  it("ne transforme pas les données manquantes en zéro pour L01", () => {
    const result = validateBalanceControls([
      line("601", { opening_debit: null, period_debit: 10, closing_debit: 10 }),
    ], fullMapping);

    expect(result.issues.some((item) => item.code === "L01")).toBe(false);
  });

  it("détecte les comptes parents et sous-comptes sans les exclure", () => {
    const result = validateBalanceControls([
      line("60"),
      line("601", {}, 3),
      line("6011", {}, 4),
    ], fullMapping);

    expect(result.issues.filter((item) => item.code === "N07")).toHaveLength(2);
    expect(result.checkedLines).toBe(3);
  });

  it("applique uniquement les exclusions explicitement fournies", () => {
    const result = validateBalanceControls([
      line("601", { period_debit: 100, closing_debit: 100 }),
      line("701", { period_credit: 100, closing_credit: 100 }, 3),
    ], fullMapping, [3]);

    expect(result.excludedLines).toBe(1);
    expect(result.issues.some((item) => item.code === "EXCLUDED_ROWS")).toBe(true);
    expect(result.issues.find((item) => item.code === "T01")?.severity).toBe("bloquant");
  });

  it("ne remplace pas les montants vides par zéro dans les contrôles de totaux", () => {
    const result = validateBalanceControls([
      line("601", { period_debit: 100, closing_debit: 100 }),
      line("701", { period_credit: null, closing_credit: 100 }, 3),
    ], fullMapping);

    expect(result.issues.find((item) => item.code === "T01_INCOMPLETE")?.severity).toBe("a_verifier");
    expect(result.issues.some((item) => item.code === "T01")).toBe(false);
    expect(result.issues.some((item) => item.code === "T02")).toBe(false);
  });

  it("ne valide pas les totaux si toutes les lignes sont explicitement exclues", () => {
    const result = validateBalanceControls([
      line("601", { period_debit: 100, closing_debit: 100 }),
      line("701", { period_credit: 100, closing_credit: 100 }, 3),
    ], fullMapping, [2, 3]);

    expect(result.issues.find((item) => item.code === "T01_NO_INCLUDED_LINES")?.severity).toBe("a_verifier");
    expect(result.issues.some((item) => item.code === "T01")).toBe(false);
  });

  it("identifie les lignes incomplètes pour le contrôle des soldes d'ouverture", () => {
    const result = validateBalanceControls([
      line("601", { opening_debit: null, period_debit: 10, closing_debit: 10 }),
      line("701", { opening_credit: 0, period_credit: 10, closing_credit: 10 }, 3),
    ], fullMapping);

    expect(result.issues.find((item) => item.code === "T03_INCOMPLETE")?.severity).toBe("a_verifier");
    expect(result.issues.some((item) => item.code === "T03")).toBe(false);
  });

  it("signale les décimales, montants négatifs et soldes D/C simultanés", () => {
    const result = validateBalanceControls([
      line("601", {
        period_debit: -10.125,
        closing_debit: 5,
        closing_credit: 5,
      }),
    ], fullMapping);

    expect(result.issues.some((item) => item.code === "N11")).toBe(true);
    expect(result.issues.find((item) => item.code === "N13")?.severity).toBe("bloquant");
    expect(result.issues.some((item) => item.code === "N14")).toBe(true);
  });
});
import { describe, expect, it } from "vitest";
import { validateBalanceControls } from "./balance-validation";
import type { BalanceColumnMapping, BalanceLineDraft } from "./balance-workbook";

const fullMapping: BalanceColumnMapping = {
  account_number: 0,
  account_label: 1,
  opening_debit: 2,
  opening_credit: 3,
  period_debit: 4,
  period_credit: 5,
  closing_debit: 6,
  closing_credit: 7,
};

function line(
  account: string,
  values: Partial<Omit<BalanceLineDraft, "source_row" | "account_number" | "account_number_raw" | "account_label" | "raw">> = {},
  sourceRow = 2,
): BalanceLineDraft {
  return {
    source_row: sourceRow,
    account_number: account,
    account_number_raw: account,
    account_label: `Compte ${account}`,
    opening_debit: 0,
    opening_credit: 0,
    period_debit: 0,
    period_credit: 0,
    closing_debit: 0,
    closing_credit: 0,
    raw: {},
    ...values,
  };
}

describe("validateBalanceControls", () => {
  it("contrôle l'équilibre des mouvements, des soldes et de l'ouverture", () => {
    const result = validateBalanceControls([
      line("601", { period_debit: 100, closing_debit: 100 }, 2),
      line("701", { period_credit: 100, closing_credit: 100 }, 3),
    ], fullMapping);

    expect(result.issues.filter((item) => ["T01", "T02", "T03"].includes(item.code))).toHaveLength(0);
  });

  it("bloque un écart de total supérieur ou égal à 1 FCFA", () => {
    const result = validateBalanceControls([
      line("601", { period_debit: 100, closing_debit: 100 }),
      line("701", { period_credit: 90, closing_credit: 90 }, 3),
    ], fullMapping);

    expect(result.issues.find((item) => item.code === "T01")?.severity).toBe("bloquant");
    expect(result.issues.find((item) => item.code === "T02")?.severity).toBe("bloquant");
  });

  it("signale un écart inférieur à 1 FCFA comme point à vérifier", () => {
    const { opening_debit, opening_credit, ...mapping } = fullMapping;
    const result = validateBalanceControls([
      line("601", { period_debit: 100.4, closing_debit: 100.4 }),
      line("701", { period_credit: 100, closing_credit: 100 }, 3),
    ], mapping);

    expect(result.issues.find((item) => item.code === "T01")?.severity).toBe("a_verifier");
  });

  it("contrôle la cohérence ouverture + mouvements = clôture ligne par ligne", () => {
    const result = validateBalanceControls([
      line("601", {
        opening_debit: 20,
        period_debit: 30,
        closing_debit: 49,
      }),
    ], fullMapping);

    expect(result.issues.find((item) => item.code === "L01")?.severity).toBe("bloquant");
  });

  it("détecte la convention où les mouvements incluent déjà les à-nouveaux", () => {
    const result = validateBalanceControls([
      line("601", {
        opening_debit: 20,
        period_debit: 50,
        closing_debit: 50,
      }),
      line("701", {
        opening_credit: 20,
        period_credit: 60,
        closing_credit: 60,
      }, 3),
    ], fullMapping);

    expect(result.issues.some((item) => item.code === "L01")).toBe(false);
    expect(result.issues.find((item) => item.code === "L02")?.severity).toBe("a_verifier");
  });

  it("ne transforme pas les données manquantes en zéro pour L01", () => {
    const result = validateBalanceControls([
      line("601", { opening_debit: null, period_debit: 10, closing_debit: 10 }),
    ], fullMapping);

    expect(result.issues.some((item) => item.code === "L01")).toBe(false);
  });

  it("détecte les comptes parents et sous-comptes sans les exclure", () => {
    const result = validateBalanceControls([
      line("60"),
      line("601", {}, 3),
      line("6011", {}, 4),
    ], fullMapping);

    expect(result.issues.filter((item) => item.code === "N07")).toHaveLength(2);
    expect(result.checkedLines).toBe(3);
  });

  it("applique uniquement les exclusions explicitement fournies", () => {
    const result = validateBalanceControls([
      line("601", { period_debit: 100, closing_debit: 100 }),
      line("701", { period_credit: 100, closing_credit: 100 }, 3),
    ], fullMapping, [3]);

    expect(result.excludedLines).toBe(1);
    expect(result.issues.some((item) => item.code === "EXCLUDED_ROWS")).toBe(true);
    expect(result.issues.find((item) => item.code === "T01")?.severity).toBe("bloquant");
  });

  it("ne remplace pas les montants vides par zéro dans les contrôles de totaux", () => {
    const result = validateBalanceControls([
      line("601", { period_debit: 100, closing_debit: 100 }),
      line("701", { period_credit: null, closing_credit: 100 }, 3),
    ], fullMapping);

    expect(result.issues.find((item) => item.code === "T01_INCOMPLETE")?.severity).toBe("a_verifier");
    expect(result.issues.some((item) => item.code === "T01")).toBe(false);
    expect(result.issues.some((item) => item.code === "T02")).toBe(false);
  });

  it("ne valide pas les totaux si toutes les lignes sont explicitement exclues", () => {
    const result = validateBalanceControls([
      line("601", { period_debit: 100, closing_debit: 100 }),
      line("701", { period_credit: 100, closing_credit: 100 }, 3),
    ], fullMapping, [2, 3]);

    expect(result.issues.find((item) => item.code === "T01_NO_INCLUDED_LINES")?.severity).toBe("a_verifier");
    expect(result.issues.some((item) => item.code === "T01")).toBe(false);
  });

  it("identifie les lignes incomplètes pour le contrôle des soldes d'ouverture", () => {
    const result = validateBalanceControls([
      line("601", { opening_debit: null, period_debit: 10, closing_debit: 10 }),
      line("701", { opening_credit: 0, period_credit: 10, closing_credit: 10 }, 3),
    ], fullMapping);

    expect(result.issues.find((item) => item.code === "T03_INCOMPLETE")?.severity).toBe("a_verifier");
    expect(result.issues.some((item) => item.code === "T03")).toBe(false);
  });

  it("signale les décimales, montants négatifs et soldes D/C simultanés", () => {
    const result = validateBalanceControls([
      line("601", {
        period_debit: -10.125,
        closing_debit: 5,
        closing_credit: 5,
      }),
    ], fullMapping);

    expect(result.issues.some((item) => item.code === "N11")).toBe(true);
    expect(result.issues.find((item) => item.code === "N13")?.severity).toBe("bloquant");
    expect(result.issues.some((item) => item.code === "N14")).toBe(true);
  });
});
