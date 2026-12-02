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
      variables: { V215: 100, V109: 90, V117: 80, V221: 73, V121: 20, V224: 17 },
    };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL017")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL018")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL019")?.status).toBe("ok");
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

  it("désactive la comparabilité des exercices de durée non standard", () => {
    expect(evaluatePeriodComparability({ variables: {}, durationMonths: 9 }, { variables: {}, durationMonths: 12 }).status).toBe("ecart");
    expect(evaluatePeriodComparability({ variables: {}, durationMonths: 12 }, { variables: {}, durationMonths: 12 }).status).toBe("ok");
  });
});
