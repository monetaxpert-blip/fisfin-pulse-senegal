import { describe, expect, it } from "vitest";
import type { FinancialIndicatorSet, FinancialPeriod, FinancialValue } from "./financial-engine";
import { evaluateFinancialControls, evaluatePeriodComparability, evaluateReferenceIntegrity } from "./financial-controls";

function value(number: number | null): FinancialValue {
  return { value: number, status: number === null ? "non_calculable" : "calcule", unit: "FCFA", formula: "fixture", dependencies: [], explanation: "fixture" };
}

const indicators = {
  IND013: value(10),
  IND014: value(5),
  IND015: value(2),
  IND016: value(7),
  IND017: value(3),
  IND023: value(10),
  IND024: value(20),
  IND025: value(5),
  IND026: value(30),
  IND027: value(25),
} as unknown as FinancialIndicatorSet;

describe("FISFIN financial statement controls", () => {
  it("bloque un bilan déséquilibré et ne traite pas les données manquantes comme zéro", () => {
    const period: FinancialPeriod = { variables: { V123: 100, V226: 90 }, tftProvided: false };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL001")?.status).toBe("ecart");
    expect(controls.find((item) => item.id === "CTRL002")?.status).toBe("non_calculable");
    expect(controls.find((item) => item.id === "CTRL020")?.status).toBe("non_applicable");
  });

  it("contrôle les identités FRNG/BFR/TN indépendamment des autres sous-totaux", () => {
    const period: FinancialPeriod = {
      variables: { V215: 100, V109: 90, V117: 80, V122: 0, V221: 73, V225: 0, V121: 20, V224: 17 },
    };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL017")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL018")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL019")?.status).toBe("ok");
  });

  it("réconcilie la CAF additive avec la méthode SYSCOHADA à partir de l'EBE", () => {
    const period: FinancialPeriod = {
      variables: { V401: 40, V323: 30, V333: 20, V336: 5, V338: 2, V340: 3, V341: 4 },
      cafAdjustments: { currentDisposalBookValue: 10, currentDisposalProceeds: 16, complete: true },
    };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL023")?.status).toBe("ok");
  });

  it("ne simule pas le contrôle CAF si les mouvements de cessions sont incomplets", () => {
    const period: FinancialPeriod = {
      variables: { V401: 40, V323: 30, V333: 20, V336: 5, V338: 2, V340: 3, V341: 4 },
      cafAdjustments: { currentDisposalBookValue: 10, currentDisposalProceeds: 16, complete: false },
    };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL023")?.status).toBe("non_calculable");
  });

  it("contrôle la valeur ajoutée et le résultat d'exploitation sans double compter les transferts", () => {
    const controls = evaluateFinancialControls(
      {
        variables: {
          V321: 10, V304: 0, V311: 0, V309: 0, V320: 0, V325: 10,
          V312: 0, V313: 0, V314: 0, V315: 0, V316: 0, V317: 0, V318: 0, V319: 0,
          V323: 10, V324: 2, V326: 1, V327: 11,
        },
      },
      indicators,
    );
    expect(controls.find((item) => item.id === "CTRL011")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL013")?.status).toBe("ok");
  });

  it("signale un stock à solde créditeur sans masquer le montant", () => {
    const controls = evaluateFinancialControls(
      { variables: { V111: -18_000_000, V112: 0, V113: 0 } },
      indicators,
    );
    const stockControl = controls.find((item) => item.id === "CTRL036");
    expect(stockControl?.status).toBe("ecart");
    expect(stockControl?.message).toContain("stocks de marchandises");
  });

  it("signale un stock d'ouverture créditeur même si le solde de clôture est débiteur", () => {
    const controls = evaluateFinancialControls(
      {
        variables: { V111: 20, V112: 0, V113: 0 },
        openingVariables: { V111: -5, V112: 0, V113: 0 },
      },
      indicators,
    );
    const stockControl = controls.find((item) => item.id === "CTRL036");
    expect(stockControl?.status).toBe("ecart");
    expect(stockControl?.message).toContain("ouverture");
  });

  it("détecte les références orphelines et les cycles de dépendance", () => {
    const result = evaluateReferenceIntegrity({
      knownVariableIds: ["V101", "V102"],
      knownIndicatorIds: ["IND001", "IND002"],
      knownDiagnosticIds: ["DR001"],
      indicatorFormulaReferences: { IND001: ["V101"], IND002: ["V999"] },
      dependencyGraph: { IND001: ["IND002"], IND002: ["IND001"] },
      alertSourceIds: ["IND001", "DR001"],
      recommendationDiagnosticIds: ["DR001"],
      indicatorUnits: { IND001: "%", IND002: "unit_unknown" },
    });
    expect(result.find((item) => item.id === "CTRL028")?.status).toBe("ecart");
    expect(result.find((item) => item.id === "CTRL030")?.status).toBe("ecart");
    expect(result.find((item) => item.id === "CTRL031")?.status).toBe("ecart");
  });

  it("valide une chaîne de références cohérente", () => {
    const result = evaluateReferenceIntegrity({
      knownVariableIds: ["V101", "V102"],
      knownIndicatorIds: ["IND001"],
      knownDiagnosticIds: ["DR001"],
      indicatorFormulaReferences: { IND001: ["V101", "V102"] },
      dependencyGraph: { IND001: [] },
      alertSourceIds: ["IND001", "DR001"],
      recommendationDiagnosticIds: ["DR001"],
      indicatorUnits: { IND001: "%" },
    });
    expect(result.filter((item) => ["CTRL028", "CTRL029", "CTRL030", "CTRL031", "CTRL034", "CTRL035"].includes(item.id)).every((item) => item.status === "ok")).toBe(true);
  });

  it("valide les périodes comparées de même durée, y compris les cumuls mensuels", () => {
    expect(evaluatePeriodComparability({ variables: {}, durationMonths: 9 }, { variables: {}, durationMonths: 12 }).status).toBe("ecart");
    expect(evaluatePeriodComparability({ variables: {}, durationMonths: 12 }, { variables: {}, durationMonths: 12 }).status).toBe("ok");
    expect(evaluatePeriodComparability({ variables: {}, durationMonths: 3 }, { variables: {}, durationMonths: 3 }).status).toBe("ok");
  });

  it("applique la tolérance d'une unité uniquement aux contrôles qui la prévoient", () => {
    const period: FinancialPeriod = {
      variables: { V123: 100, V226: 100.5, V109: 10, V101: 1, V102: 1, V103: 1, V104: 1, V105: 1, V106: 1, V108: 3 },
    };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL001")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL002")?.status).toBe("ecart");
  });

  it("détecte un signe négatif neutralisé par le moteur", () => {
    const period: FinancialPeriod = {
      variables: { V210: -10, V215: 10, V109: 20, V121: 5, V224: 10, V342: -5, V310: 100 },
    };
    const incorrectIndicators = {
      ...indicators,
      IND012: value(1),
      IND013: value(0),
      IND017: value(0),
      IND008: value(0),
    } as FinancialIndicatorSet;
    const controls = evaluateFinancialControls(period, incorrectIndicators);
    expect(controls.find((item) => item.id === "CTRL032")?.status).toBe("ecart");
  });

  it("marque N-1 absent comme non applicable pour les contrôles de comparabilité", () => {
    const controls = evaluateFinancialControls({ variables: {}, durationMonths: 12 }, indicators);
    expect(controls.find((item) => item.id === "CTRL033")?.status).toBe("non_applicable");
  });
});


describe("CTRL020–CTRL022 — tests TFT du référentiel", () => {
  it("valide un TFT cohérent de type expansion financée par emprunt", () => {
    const period: FinancialPeriod = {
      tftProvided: true,
      variables: { V403: 25, V406: -38, V411: 17, V412: 4, V413: 10, V414: 14, V121: 14, V224: 0 },
    };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL020")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL021")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL022")?.status).toBe("ok");
  });

  it("détecte le rapprochement TFT / bilan incohérent du cas négatif de référence", () => {
    const period: FinancialPeriod = {
      tftProvided: true,
      variables: { V403: 25, V406: -38, V411: 19, V412: 6, V413: 10, V414: 16, V121: 14, V224: 0 },
    };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL020")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL021")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL022")?.status).toBe("ecart");
  });
});
