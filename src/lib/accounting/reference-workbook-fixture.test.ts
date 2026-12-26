import { describe, expect, it } from "vitest";
import { calculateFinancialIndicators } from "./financial-engine";
import { evaluateFinancialControls } from "./financial-controls";
import { deriveFinancialVariables } from "./syscohada-mapping";
import type { FinancialPeriod } from "./financial-engine";

// Fixture reconstituée à partir des valeurs de référence de 06_Validation_Numerique
// et des identités de bilan/SIG du classeur maître FISFIN.
const sourceVariables: Record<string, number> = {
  V101: 80, V102: 0, V103: 0, V104: 0, V105: 0, V106: 0, V108: 0, V124: 0,
  V110: 0, V111: 10, V112: 5, V113: 2.1416666667, V114: 0, V115: 45, V116: 7.8583333333,
  V118: 0, V119: 0, V120: 35, V122: 0,
  V201: 80, V202: 0, V203: 0, V204: 0, V205: 0, V206: 0, V207: 20, V208: 0, V209: 0,
  V211: 30, V212: 0, V213: 0, V216: 0, V217: 5, V218: 20, V219: 5, V220: 5,
  V222: 0, V223: 20, V225: 0,
  V301: 0, V302: 0, V303: 0, V305: 200, V306: 100, V307: 0, V308: 0, V309: 0, V320: 0, V343: 0,
  V344: 0, V345: 0, V346: 0, V347: 0, V348: 0, V349: 0, V350: 0,
  V312: 100, V313: 0, V314: 0, V315: 0, V316: 75, V317: 0, V318: 0, V319: 0, V322: 71,
  V324: 0, V325: 0, V326: 20, V328: 0, V329: 0, V330: 0, V331: 0, V332: 0,
  V335: 0, V336: 0, V337: 0, V338: 0, V340: 0, V341: 14,
};

describe("FISFIN — référence numérique du classeur maître", () => {
  it("reproduit les indicateurs de la PME saine de validation numérique", () => {
    const derived = deriveFinancialVariables(sourceVariables);
    const current: FinancialPeriod = {
      variables: derived.variables,
      durationMonths: 12,
      periodType: "annuelle",
      tftProvided: false,
    };
    const previous: FinancialPeriod = {
      variables: { V310: 260, V321: 108.3333333333 },
      durationMonths: 12,
      periodType: "annuelle",
      tftProvided: false,
    };
    const indicators = calculateFinancialIndicators(current, previous);

    expect(indicators.IND001.value).toBeCloseTo(15.38, 1);
    expect(indicators.IND003.status).toBe("non_applicable");
    expect(indicators.IND004.value).toBeCloseTo(41.67, 2);
    expect(indicators.IND005.value).toBe(18);
    expect(indicators.IND006.value).toBeCloseTo(11.33, 2);
    expect(indicators.IND007.value).toBeCloseTo(56.8, 1);
    expect(indicators.IND008.value).toBeCloseTo(6.67, 2);
    expect(indicators.IND009.value).toBe(0);
    expect(indicators.IND010.value).toBe(20);
    expect(indicators.IND011.value).toBeCloseTo(18.38, 2);
    expect(indicators.IND012.value).toBeCloseTo(54.05, 2);
    expect(indicators.IND013.value).toBe(50);
    expect(indicators.IND014.value).toBeCloseTo(35, 6);
    expect(indicators.IND015.value).toBe(0);
    expect(indicators.IND016.value).toBeCloseTo(35, 6);
    expect(indicators.IND017.value).toBe(15);
    expect(indicators.IND018.value).toBeCloseTo(1.9091, 4);
    expect(indicators.IND019.value).toBeCloseTo(1.5974, 4);
    expect(indicators.IND020.value).toBeCloseTo(0.6364, 4);
    expect(indicators.IND021.value).toBe(30);
    expect(indicators.IND022.value).toBe(0.75);
    expect(indicators.IND023.value).toBeCloseTo(61.71, 2);
    expect(indicators.IND024.value).toBe(54);
    expect(indicators.IND025.value).toBeCloseTo(41.14, 2);
    expect(indicators.IND026.value).toBeCloseTo(115.71, 2);
    expect(indicators.IND027.value).toBeCloseTo(74.57, 2);
    expect(indicators.IND028.status).toBe("non_calculable");
    expect(indicators.IND029.status).toBe("non_calculable");
    expect(indicators.IND030.value).toBeCloseTo(13.33, 2);
  });

  it("valide les contrôles croisés du bilan, du BFR, du FRNG et de la trésorerie", () => {
    const derived = deriveFinancialVariables(sourceVariables);
    const period: FinancialPeriod = { variables: derived.variables, durationMonths: 12, tftProvided: false };
    const indicators = calculateFinancialIndicators(period);
    const controls = evaluateFinancialControls(period, indicators);
    const criticalDifferences = controls.filter((item) => item.status === "ecart");
    expect(criticalDifferences).toHaveLength(0);
    expect(controls.find((item) => item.id === "CTRL001")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL017")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL018")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL019")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL023")?.status).toBe("non_calculable");
    expect(controls.find((item) => item.id === "CTRL020")?.status).toBe("non_applicable");
  });
});
