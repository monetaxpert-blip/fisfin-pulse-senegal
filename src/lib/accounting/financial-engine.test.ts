import { describe, expect, it } from "vitest";
import {
  calculateDynamicAnalysis,
  DERIVED_FINANCIAL_VARIABLE_IDS,
  calculateFinancialIndicators,
  calculateHorizontalAnalysis,
  calculateVerticalAnalysis,
  getFinancialIndicatorName,
  getFinancialVariableName,
  getReadableFinancialFormula,
  type FinancialPeriod,
} from "./financial-engine";

const currentVariables: Record<string, number> = {
  V301: 500, V302: 100, V303: 0, V304: 200, V310: 1000, V312: 10, V313: 10, V314: 10, V315: 10,
  V321: 400, V322: 200, V323: 150, V327: 100, V339: 10, V342: 50,
  V109: 500, V110: 4, V111: 20, V112: 10, V113: 0, V114: 10, V115: 30, V116: 10,
  V117: 84, V121: 50, V123: 1000, V201: 100, V210: 250, V214: 150,
  V216: 2, V217: 5, V218: 15, V219: 5, V220: 5, V221: 100, V224: 20, V226: 1000,
  V215: 600, V401: 30, V403: 60, V406: -20,
};

const current: FinancialPeriod = {
  variables: currentVariables,
  openingVariables: { V111: 20, V112: 10, V113: 0, V115: 30, V218: 15 },
  durationMonths: 12,
  tftProvided: true,
};

const previous: FinancialPeriod = {
  variables: { V310: 800, V321: 350 },
  durationMonths: 12,
};

describe("FISFIN financial indicator engine", () => {
  it("calcule les 30 indicateurs définis par formule dans le référentiel", () => {
    const indicators = calculateFinancialIndicators(current, previous);
    expect(Object.keys(indicators)).toHaveLength(30);
    expect(indicators.IND001.value).toBe(25);
    expect(indicators.IND002.value).toBeCloseTo(14.285714, 5);
    expect(indicators.IND003.value).toBe(40);
    expect(indicators.IND008.value).toBe(5);
    expect(indicators.IND009.value).toBe(20);
    expect(indicators.IND010.value).toBe(20);
    expect(indicators.IND011.value).toBe(10);
    expect(indicators.IND012.value).toBe(25);
    expect(indicators.IND013.value).toBe(100);
    expect(indicators.IND014.value).toBe(50);
    expect(indicators.IND015.value).toBe(2);
    expect(indicators.IND016.value).toBe(52);
    expect(indicators.IND017.value).toBe(30);
    expect(indicators.IND018.value).toBeCloseTo(134 / 120, 6);
    expect(indicators.IND019.value).toBeCloseTo(104 / 120, 6);
    expect(indicators.IND020.value).toBeCloseTo(50 / 120, 6);
    expect(indicators.IND021.value).toBe(60);
    expect(indicators.IND022.value).toBe(5);
    expect(indicators.IND023.value).toBeCloseTo((30 / 140) * 360, 6);
    expect(indicators.IND024.value).toBeCloseTo(10.8, 8);
    expect(indicators.IND025.value).toBeCloseTo((15 / 140) * 360, 6);
    expect(indicators.IND026.value).toBeCloseTo((30 / 140) * 360 + 10.8, 6);
    expect(indicators.IND027.value).toBeCloseTo((30 / 140) * 360 + 10.8 - (15 / 140) * 360, 6);
    expect(indicators.IND028.value).toBe(1.2);
    expect(indicators.IND029.value).toBe(40);
    expect(indicators.IND030.value).toBe(3);
    expect(["IND024", "IND025", "IND026", "IND027"].every((id) => indicators[id as keyof typeof indicators].status === "a_verifier")).toBe(true);
    expect(Object.entries(indicators).filter(([id]) => !["IND024", "IND025", "IND026", "IND027"].includes(id)).every(([, indicator]) => indicator.status === "calcule")).toBe(true);
  });

  it("calcule les délais à partir des soldes de clôture et de la durée réelle de la période", () => {
    const indicators = calculateFinancialIndicators({ ...current, durationMonths: 1 });
    expect(indicators.IND023.value).toBeCloseTo((30 / 140) * 30, 6);
    expect(indicators.IND024.value).toBeCloseTo(0.9, 6);
    expect(indicators.IND025.value).toBeCloseTo((15 / 140) * 30, 6);
  });

  it("calcule le délai global avec les produits finis en signalant la limite de la base d'achats", () => {
    const indicators = calculateFinancialIndicators({
      ...current,
      variables: { ...currentVariables, V113: 10 },
      openingVariables: { ...current.openingVariables, V113: 10 },
    });
    expect(indicators.IND023.value).toBeCloseTo((40 / 140) * 360, 6);
    expect(indicators.IND023.status).toBe("a_verifier");
    expect(indicators.IND023.explanation).toContain("coût de production correspondant n'est pas isolé");
  });

  it("rend le BFR et la liquidité générale non calculables si un stock est créditeur à la clôture", () => {
    const indicators = calculateFinancialIndicators({
      ...current,
      variables: { ...currentVariables, V111: -10 },
      openingVariables: { ...current.openingVariables, V111: 20 },
    });
    expect(indicators.IND014.status).toBe("non_calculable");
    expect(indicators.IND016.status).toBe("non_calculable");
    expect(indicators.IND018.status).toBe("non_calculable");
    expect(indicators.IND019.value).not.toBeNull();
  });

  it("refuse un délai de rotation lorsque le stock présente un solde créditeur anormal", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V111: -18_000_000, V112: 0, V113: 0, V302: 30_000_000, V312: 4_000_000, V313: 0, V314: 0, V315: 0 },
    });
    expect(indicators.IND023.value).toBeNull();
    expect(indicators.IND023.status).toBe("non_calculable");
    expect(indicators.IND023.explanation).toContain("solde créditeur anormal");
  });

  it("bloque la durée de stockage si une catégorie reste créditrice malgré un stock total positif", () => {
    const indicators = calculateFinancialIndicators({
      variables: {
        V111: -10,
        V112: 50,
        V113: 0,
        V302: 30,
        V312: 4,
        V313: 0,
        V314: 0,
        V315: 0,
      },
    });
    expect(indicators.IND023.value).toBeNull();
    expect(indicators.IND023.status).toBe("non_calculable");
    expect(indicators.IND023.explanation).toContain("Stocks de marchandises");
  });

  it("expose des intitulés financiers lisibles à la place des identifiants techniques", () => {
    expect(getFinancialIndicatorName("IND003")).toBe("Taux de marge commerciale");
    expect(getReadableFinancialFormula("IND003")).toBe("Marge commerciale / Ventes de marchandises");
    expect(getReadableFinancialFormula("IND016")).toContain("Besoin en fonds de roulement d'exploitation");
    expect(getFinancialIndicatorName("IND023")).toBe("Durée moyenne de stockage des marchandises et approvisionnements");
    expect(getReadableFinancialFormula("IND023")).toContain("Stocks de marchandises");
    expect(getReadableFinancialFormula("IND023")).not.toContain("V111");
    expect(getFinancialVariableName("V118")).toBe("Titres de placement");
    expect(getFinancialVariableName("V223")).toBe("Banques, crédits de trésorerie et découverts");
    expect(getReadableFinancialFormula("IND001")).toContain("Chiffre d'affaires (exercice courant)");
    expect(getReadableFinancialFormula("IND001")).toContain("Chiffre d'affaires (exercice précédent)");
    for (const id of Object.keys(calculateFinancialIndicators(current)) as Array<Parameters<typeof getReadableFinancialFormula>[0]>) {
      expect(getReadableFinancialFormula(id)).not.toMatch(/\b(?:V\d{3}|IND\d{3})\b/);
    }
  });

  it("ne remplace jamais les postes manquants par zéro dans le BFR", () => {
    const period: FinancialPeriod = {
      variables: { V110: 0, V216: 0, V121: 10, V224: 0 },
    };
    const indicators = calculateFinancialIndicators(period);
    expect(indicators.IND014.status).toBe("non_calculable");
    expect(indicators.IND014.value).toBeNull();
    expect(indicators.IND016.status).toBe("non_calculable");
    expect(indicators.IND017.value).toBe(10);
  });

  it("traite un poste explicitement déclaré absent comme zéro avec réserve", () => {
    const period: FinancialPeriod = {
      variables: {
        V111: 10, V112: null, V113: 0, V114: 0, V115: 0, V116: 0,
        V217: 0, V218: 0, V219: 0, V220: 0, V110: 0, V216: 0,
      },
      structurallyAbsentVariables: ["V112", "V113", "V114", "V115", "V116", "V217", "V218", "V219", "V220"],
    };
    const indicators = calculateFinancialIndicators(period);
    expect(indicators.IND014.value).toBe(10);
    expect(indicators.IND014.status).toBe("a_verifier");
  });

  it("désactive la croissance si les exercices ne couvrent pas chacun 12 mois", () => {
    const indicators = calculateFinancialIndicators({ ...current, durationMonths: 9 }, previous);
    expect(indicators.IND001.status).toBe("non_applicable");
    expect(indicators.IND001.value).toBeNull();
  });

  it("n'invente jamais les flux de trésorerie quand le TFT est absent", () => {
    const indicators = calculateFinancialIndicators({ ...current, tftProvided: false });
    expect(indicators.IND028.status).toBe("non_calculable");
    expect(indicators.IND029.status).toBe("non_calculable");
  });

  it("distingue la variation absolue calculable de la variation relative sur base nulle", () => {
    const result = calculateHorizontalAnalysis(120, 0);
    expect(result.absolute.value).toBe(120);
    expect(result.relative.value).toBeNull();
    expect(result.relative.status).toBe("non_calculable");
  });

  it("calcule l'analyse verticale uniquement avec un total positif", () => {
    expect(calculateVerticalAnalysis(25, 100).value).toBe(25);
    expect(calculateVerticalAnalysis(25, 0).status).toBe("non_calculable");
  });

  it("qualifie l'accélération, le ralentissement et l'inversion sur trois exercices", () => {
    expect(calculateDynamicAnalysis(100, 110, 132).value).toBe("accélération");
    expect(calculateDynamicAnalysis(100, 120, 132).value).toBe("ralentissement");
    expect(calculateDynamicAnalysis(100, 120, 108).value).toBe("inversion");
    expect(calculateDynamicAnalysis(100, 100, 120).value).toBe("stabilisation");
  });
});

describe("Extended indicators IND031–IND033", () => {
  it("distingue historique absent, base nulle et analyse dynamique", () => {
    const horizontal = calculateHorizontalAnalysis(100, undefined);
    expect(horizontal.absolute.status).toBe("non_applicable");
    expect(calculateDynamicAnalysis(0, 10, 20).status).toBe("non_calculable");
  });
});


describe("Impact ciblé des postes déclarés absents", () => {
  it("ne dégrade que les indicateurs dépendant réellement du poste absent", () => {
    const period: FinancialPeriod = {
      ...current,
      structurallyAbsentVariables: ["V112"],
    };
    const indicators = calculateFinancialIndicators(period, previous);
    expect(indicators.IND003.status).toBe("calcule");
    expect(indicators.IND014.status).toBe("a_verifier");
  });

  it("propage la réserve lorsqu'un poste absent intervient dans un sous-total dérivé", () => {
    const period: FinancialPeriod = {
      ...current,
      structurallyAbsentVariables: ["V302"],
      derivedVariableIds: ["V304"],
    };
    const indicators = calculateFinancialIndicators(period, previous);
    expect(indicators.IND003.status).toBe("a_verifier");
  });
});

describe("Vérification ciblée des postes déclarés absents", () => {
  it("marque uniquement les indicateurs dépendant directement d'un poste absent", () => {
    const period = {
      ...current,
      structurallyAbsentVariables: ["V112"],
    };
    const indicators = calculateFinancialIndicators(period, previous);
    expect(indicators.IND014.status).toBe("a_verifier");
    expect(indicators.IND013.status).toBe("calcule");
  });
});


describe("Comparaisons entre périodes", () => {
  it("propage les réserves de N-1 uniquement vers les indicateurs comparatifs", () => {
    const currentPeriod: FinancialPeriod = {
      ...current,
      derivedVariableIds: ["V310"],
    };
    const previousPeriod: FinancialPeriod = {
      ...previous,
      structurallyAbsentVariables: ["V309"],
      derivedVariableIds: ["V310"],
    };
    const indicators = calculateFinancialIndicators(currentPeriod, previousPeriod);
    expect(indicators.IND001.status).toBe("a_verifier");
    expect(indicators.IND003.status).toBe("calcule");
  });
});

describe("IND009 — résultat HAO supérieur au résultat net", () => {
  it("explique la compensation lorsque le ratio dépasse 100 %", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V339: 65, V342: 10 },
    });
    expect(indicators.IND009.value).toBe(650);
    expect(indicators.IND009.explanation).toContain("compensation");
  });
});


describe("IND028–IND029 — tableau des flux de trésorerie", () => {
  it("calcule conversion du résultat et flux disponible uniquement avec un TFT fourni", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V403: 25, V406: -38, V342: 20 },
      tftProvided: true,
    });
    expect(indicators.IND028.value).toBe(1.25);
    expect(indicators.IND029.value).toBe(-13);
    expect(indicators.IND028.status).toBe("calcule");
  });
});


describe("Derived variables are never declared structurally absent", () => {
  it("protects calculated subtotals while keeping direct account variables eligible", () => {
    for (const id of ["V107", "V109", "V117", "V121", "V123", "V304", "V310", "V311", "V321", "V323", "V327", "V333", "V334", "V339", "V342", "V207", "V210", "V214", "V215", "V221", "V224", "V226", "V401"]) {
      expect(DERIVED_FINANCIAL_VARIABLE_IDS.has(id)).toBe(true);
    }
    expect(DERIVED_FINANCIAL_VARIABLE_IDS.has("V301")).toBe(false);
    expect(DERIVED_FINANCIAL_VARIABLE_IDS.has("V312")).toBe(false);
    expect(DERIVED_FINANCIAL_VARIABLE_IDS.has("V218")).toBe(false);
  });
});
