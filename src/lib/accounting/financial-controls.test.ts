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

  it("ne qualifie pas un bilan de déséquilibré lorsque les postes nécessaires manquent", () => {
    const controls = evaluateFinancialControls({ variables: {} }, indicators);
    const balanceControl = controls.find((item) => item.id === "CTRL001");
    expect(balanceControl?.status).toBe("non_calculable");
    expect(balanceControl?.message).toContain("données nécessaires absentes");
    expect(balanceControl?.message).not.toContain("Bilan déséquilibré");
  });

  it("diffère les contrôles de bilan mensuel tant que le résultat YTD n'est pas reconstitué", () => {
    const controls = evaluateFinancialControls({
      periodType: "periodique",
      variables: { V123: 100, V226: 100, V207: 50, V342: 20 },
    }, indicators);
    expect(controls.find((item) => item.id === "CTRL001")?.status).toBe("non_calculable");
    expect(controls.find((item) => item.id === "CTRL016")?.status).toBe("non_calculable");
  });

  it("compare le résultat du bilan au résultat YTD, pas au résultat du seul mois", () => {
    const controls = evaluateFinancialControls({
      periodType: "periodique",
      yearToDateNetIncome: 50,
      variables: { V123: 100, V226: 100, V207: 50, V342: 20 },
    }, indicators);
    expect(controls.find((item) => item.id === "CTRL001")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL016")?.status).toBe("ok");
  });

  it("contrôle les identités FRNG/BFR/TN indépendamment des autres sous-totaux", () => {
    const period: FinancialPeriod = {
      variables: { V215: 100, V109: 90, V117: 80, V221: 73, V121: 20, V224: 17 },
    };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL017")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL018")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL019")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL025")?.status).toBe("ok");
  });

  it("contrôle la valeur ajoutée avec les postes TI (781), 754 et 654 du SIG SYSCOHADA", () => {
    const period: FinancialPeriod = { variables: {
      V304: 10, V311: 20, V309: 2, V320: 3, V343: 4, V344: 5, V350: 0, V351: 0, V325: 6,
      V312: 1, V313: 1, V314: 1, V315: 1, V316: 1, V317: 1, V318: 1, V319: 1, V345: 2,
      V321: 40,
    } };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL011")?.status).toBe("ok");
  });

  it("bloque un stock de marchandises créditeur (ex. compte 311) sans masquer le montant", () => {
    const controls = evaluateFinancialControls(
      { variables: { V111: -18_000_000, V112: 0, V113: 0 } },
      indicators,
    );
    const stockControl = controls.find((item) => item.id === "CTRL036");
    expect(stockControl?.status).toBe("ecart");
    expect(stockControl?.severity).toBe("critique");
    expect(stockControl?.message).toContain("stocks de marchandises");
  });

  it("bloque un stock d'ouverture créditeur même si le stock de clôture est nul", () => {
    const controls = evaluateFinancialControls(
      {
        variables: { V111: 0, V112: 0, V113: 0 },
        openingVariables: { V111: -1_000, V112: 0, V113: 0 },
        openingBalancesComplete: true,
      },
      indicators,
    );
    expect(controls.find((item) => item.id === "CTRL036")?.status).toBe("ecart");
  });

  it("bloque les soldes anormaux des quatre postes de trésorerie", () => {
    const controls = evaluateFinancialControls(
      { variables: { V118: 0, V119: 0, V120: -5_000, V222: 0, V223: 0 } },
      indicators,
    );
    expect(controls.find((item) => item.id === "CTRL037")?.status).toBe("ecart");
    expect(controls.find((item) => item.id === "CTRL037")?.severity).toBe("critique");
  });

  it("signale un solde débiteur anormal sur les crédits d'escompte", () => {
    const controls = evaluateFinancialControls(
      { variables: { V118: 0, V119: 0, V120: 0, V222: -5_000, V223: 0 } },
      indicators,
    );
    expect(controls.find((item) => item.id === "CTRL037")?.status).toBe("ecart");
  });

  it("ne valide pas le contrôle de trésorerie si un poste n'est pas renseigné", () => {
    const controls = evaluateFinancialControls(
      { variables: { V118: 0, V119: 0, V120: 0, V222: 0 } },
      indicators,
    );
    expect(controls.find((item) => item.id === "CTRL037")?.status).toBe("non_calculable");
  });

  it("signale les soldes clients créditeurs et fournisseurs débiteurs", () => {
    const controls = evaluateFinancialControls(
      { variables: { V115: -100, V218: -200 } },
      indicators,
    );
    expect(controls.find((item) => item.id === "CTRL038")?.status).toBe("ecart");
    expect(controls.find((item) => item.id === "CTRL039")?.status).toBe("ecart");
  });

  it("ne simule pas le contrôle soustractif de CAF tant que la formule de référence est incomplète", () => {
    const controls = evaluateFinancialControls(
      { variables: { V401: 410, V342: 300, V326: 20, V332: 5, V324: 10, V329: 2, V337: 4, V335: 3 } },
      indicators,
    );
    expect(controls.find((item) => item.id === "CTRL023")?.status).toBe("non_calculable");
    expect(controls.find((item) => item.id === "CTRL023")?.message).toContain("méthode soustractive");
  });

  it("intègre les transferts de charges 781 dans la valeur ajoutée sans les compter deux fois dans le résultat d'exploitation", () => {
    const period: FinancialPeriod = {
      variables: {
        V304: 60, V311: 0, V309: 0, V320: 0, V343: 0, V344: 0, V345: 0, V325: 10,
        V312: 0, V313: 0, V314: 0, V315: 0, V316: 0, V317: 0, V318: 0, V319: 0,
        V321: 70, V322: 0, V323: 70, V324: 0, V325: 10, V326: 0, V327: 70, V349: 0, V350: 0, V351: 0, V354: 0,
      },
    };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL011")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL013")?.status).toBe("ok");
  });

  it("contrôle les sous-totaux financier, HAO et la CAF additive avec les comptes de provisions détaillés", () => {
    const period: FinancialPeriod = { variables: {
      V328: 10, V329: 3, V330: 2, V352: 4, V331: 5, V332: 5, V355: 2, V333: 7,
      V335: 10, V336: 5, V346: 1, V348: 1, V353: 4, V337: 2, V338: 2, V347: 3, V356: 1, V339: 13,
      V342: 100, V326: 20, V332: 5, V347: 3, V324: 10, V346: 1, V350: 4, V345: 6, V344: 1, V335: 10, V349: 2, V325: 2, V330: 2, V348: 1, V401: 105,
    } };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL040")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL041")?.status).toBe("ok");
    expect(controls.find((item) => item.id === "CTRL042")?.status).toBe("ok");
    const wronglyDeductedTransfers = evaluateFinancialControls(
      { ...period, variables: { ...period.variables, V401: 100 } },
      indicators,
    );
    expect(wronglyDeductedTransfers.find((item) => item.id === "CTRL042")?.status).toBe("ecart");
  });

  it("contrôle aussi les soldes d'ouverture anormaux des stocks, clients et fournisseurs", () => {
    const period: FinancialPeriod = {
      openingBalancesComplete: true,
      openingVariables: { V111: -5, V112: 0, V113: 0, V115: -2, V218: -3 },
      variables: { V111: 50, V112: 0, V113: 0, V115: 10, V218: 10 },
    };
    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL036")?.status).toBe("ecart");
    expect(controls.find((item) => item.id === "CTRL038")?.status).toBe("ecart");
    expect(controls.find((item) => item.id === "CTRL039")?.status).toBe("ecart");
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
    expect(evaluatePeriodComparability({ variables: {}, durationMonths: 12, periodType: "annuelle" }, { variables: {}, durationMonths: 12, periodType: "annuelle" }).status).toBe("ok");
    expect(evaluatePeriodComparability({ variables: {}, durationMonths: 12 }, { variables: {}, durationMonths: 12 }).status).toBe("ecart");
  });

  it("applique la tolérance d'une unité uniquement aux contrôles qui la prévoient", () => {
    const period: FinancialPeriod = {
      variables: { V123: 100, V226: 100.5, V109: 10, V101: 1, V102: 1, V103: 1, V104: 1, V105: 1, V106: 1, V108: 3, V124: 0 },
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
