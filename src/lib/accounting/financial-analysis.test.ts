import { describe, expect, it } from "vitest";
import {
  asPercentage,
  calculateRatio,
  calculateStructuralAnalysis,
} from "./financial-analysis";

describe("calculateStructuralAnalysis", () => {
  it("calcule FRNG et trésorerie nette selon les variables du référentiel", () => {
    const result = calculateStructuralAnalysis({
      V215: 12_000_000,
      V109: 8_000_000,
      V121: 1_500_000,
      V224: 500_000,
    });

    expect(result.frng).toMatchObject({ value: 4_000_000, status: "calcule", formula: "V215 - V109" });
    expect(result.netCash).toMatchObject({ value: 1_000_000, status: "calcule", formula: "V121 - V224" });
    expect(result.consistency.status).toBe("non_verifiable");
    expect(result.bfrReconciliation.value).toBeNull();
  });

  it("ne remplace pas les variables manquantes par zéro", () => {
    const result = calculateStructuralAnalysis({ V215: 10_000, V109: null, V121: 200 });
    expect(result.frng.status).toBe("non_calculable");
    expect(result.frng.value).toBeNull();
    expect(result.netCash.status).toBe("non_calculable");
    expect(result.netCash.value).toBeNull();
  });

  it("contrôle l'identité avec un BFR calculé indépendamment", () => {
    const result = calculateStructuralAnalysis({
      V215: 12_000_000,
      V109: 8_000_000,
      V121: 1_500_000,
      V224: 500_000,
    }, 3_000_000);

    expect(result.consistency.status).toBe("coherent");
    expect(result.bfrReconciliation.value).toBe(0);
  });

  it("signale un écart sans corriger les données sources", () => {
    const result = calculateStructuralAnalysis({
      V215: 12_000_000,
      V109: 8_000_000,
      V121: 1_500_000,
      V224: 500_000,
    }, 2_700_000);

    expect(result.consistency.status).toBe("ecart");
    expect(result.bfrReconciliation.value).toBe(300_000);
  });
});

describe("calculateRatio", () => {
  it("calcule un ratio et distingue un dénominateur nul", () => {
    expect(calculateRatio(25, 100, "A / B", ["A", "B"])).toMatchObject({ value: 0.25, status: "calcule" });
    expect(calculateRatio(25, 0, "A / B", ["A", "B"])).toMatchObject({ value: null, status: "non_applicable" });
  });

  it("préserve l'absence de données", () => {
    expect(calculateRatio(25, null, "A / B", ["A", "B"])).toMatchObject({ value: null, status: "non_calculable" });
  });

  it("convertit un ratio en pourcentage", () => {
    expect(asPercentage(calculateRatio(25, 100, "A / B", ["A", "B"]))).toMatchObject({
      value: 25,
      status: "calcule",
      unit: "pourcentage",
    });
  });
});
