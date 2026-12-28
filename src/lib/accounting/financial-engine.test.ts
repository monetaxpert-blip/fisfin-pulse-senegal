import { describe, expect, it } from "vitest";
import {
  calculateDynamicAnalysis,
  DERIVED_FINANCIAL_VARIABLE_IDS,
  calculateFinancialIndicators,
  calculateHorizontalAnalysis,
  calculateVerticalAnalysis,
  getFinancialIndicatorName,
  getReadableFinancialFormula,
  isFinancialVariableAffectedByAssumptions,
  type FinancialPeriod,
} from "./financial-engine";

const currentVariables: Record<string, number> = {
  V301: 500, V302: 100, V303: 0, V304: 200, V310: 1000, V312: 10, V313: 10, V314: 10, V315: 10, V316: 0, V317: 0,
  V321: 400, V322: 200, V323: 150, V327: 100, V339: 10, V342: 50,
  V109: 500, V110: 4, V111: 20, V112: 10, V113: 5, V114: 10, V115: 30, V116: 5, V122: 370,   V117: 80, V121: 50, V123: 1000, V201: 100, V206: 150, V207: 0, V210: 250, V211: 120, V212: 30, V213: 0, V214: 150, V222: 0, V223: 2,
  V216: 2, V217: 5, V218: 15, V219: 5, V220: 5, V221: 100, V227: 0, V228: 0, V224: 2, V226: 1000,
  V215: 600, V401: 30, V403: 60, V406: -20,
};

const current: FinancialPeriod = {
  variables: currentVariables,
  openingVariables: {
    V101: 500, V102: 0, V103: 0, V104: 0, V105: 0, V106: 0, V108: 0,     V110: 4, V111: 20, V112: 10, V113: 5, V114: 10, V116: 5,
    V118: 0, V119: 0, V120: 50, V122: 366,
    V201: 100, V202: 0, V203: 0, V204: 0, V205: 0, V206: 150, V207: 0, V208: 0, V209: 0,
    // Valeurs volontairement différentes : IND024/IND025 doivent utiliser les soldes de clôture.
    V115: 10, V217: 2,
    V218: 100,
  },
  openingBalancesComplete: true,
  durationMonths: 12,
  periodType: "annuelle",
  tftProvided: true,
};

const previous: FinancialPeriod = {
  variables: { V310: 800, V321: 350 },
  durationMonths: 12,
  periodType: "annuelle",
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
    expect(indicators.IND017.value).toBe(48);
    expect(indicators.IND018.value).toBeCloseTo(130 / 102, 6);
    expect(indicators.IND019.value).toBeCloseTo(95 / 102, 6);
    expect(indicators.IND020.value).toBeCloseTo(50 / 102, 6);
    expect(indicators.IND021.value).toBe(60);
    expect(indicators.IND022.value).toBe(5);
    expect(indicators.IND023.value).toBe(90);
    expect(indicators.IND024.value).toBeCloseTo(5.94, 8);
    expect(indicators.IND025.value).toBeCloseTo((47.5 / 120) * 360, 6);
    expect(indicators.IND026.value).toBeCloseTo(95.94, 6);
    expect(indicators.IND027.value).toBeCloseTo(95.94 - (47.5 / 120) * 360, 6);
    expect(indicators.IND028.value).toBe(1.2);
    expect(indicators.IND029.value).toBe(40);
    expect(indicators.IND030.value).toBe(3);
    expect(indicators.IND024.status).toBe("a_verifier");
    expect(indicators.IND025.status).toBe("a_verifier");
    expect(indicators.IND026.status).toBe("a_verifier");
    expect(indicators.IND027.status).toBe("a_verifier");
    expect(Object.entries(indicators).filter(([id]) => !["IND010", "IND023", "IND024", "IND025", "IND026", "IND027"].includes(id)).every(([, indicator]) => indicator.status === "calcule")).toBe(true);
  });

  it("refuse une trésorerie nette incohérente entre trésorerie directe et FRNG moins BFR", () => {
    const indicators = calculateFinancialIndicators({
      variables: {
        V109: 500, V110: 4, V111: 20, V112: 10, V113: 5, V114: 10, V115: 30, V116: 5,
        V117: 80, V121: 50, V122: 370, V201: 100, V206: 150, V207: 0, V210: 250,
        V211: 120, V212: 30, V213: 0, V214: 150, V215: 600,
        V216: 2, V217: 5, V218: 15, V219: 5, V220: 5, V221: 100, V222: 0, V223: 20, V227: 0,
        V224: 20, V226: 1000, V228: 0,
      },
    });
    expect(indicators.IND013.value).toBe(100);
    expect(indicators.IND016.value).toBe(52);
    expect(indicators.IND017.value).toBeNull();
    expect(indicators.IND017.status).toBe("a_verifier");
    expect(indicators.IND017.explanation).toContain("réconciliation");
  });

  it("ne calcule pas le ratio d'endettement si les dettes financières ou les capitaux propres sont incomplets", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V210: 25_000_000 },
    });
    expect(indicators.IND021.value).toBeNull();
    expect(indicators.IND021.status).toBe("non_calculable");
  });

  it("intègre les provisions financières à court terme au BFR hors exploitation, pas au BFR d'exploitation", () => {
    const indicators = calculateFinancialIndicators({
      variables: {
        V110: 100, V216: 10, V227: 20,
        V111: 0, V112: 0, V113: 0, V114: 0, V115: 0, V116: 0,
        V217: 0, V218: 0, V219: 0, V220: 0, V228: 0,
      },
    });
    expect(indicators.IND014.value).toBe(0);
    expect(indicators.IND015.value).toBe(70);
    expect(indicators.IND016.value).toBe(70);
  });

  it("traite une provision financière explicitement absente comme zéro sans réserve", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V110: 100, V216: 10 },
      structurallyAbsentVariables: ["V227"],
    });
    expect(indicators.IND015.value).toBe(90);
    expect(indicators.IND015.status).toBe("calcule");
  });

  it("refuse un délai de rotation lorsque le stock présente un solde créditeur anormal", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V111: -18_000_000, V112: 0, V113: 0, V302: 30_000_000, V303: 0, V312: 4_000_000, V313: 0, V314: 0, V315: 0 },
    });
    expect(indicators.IND023.value).toBeNull();
    expect(indicators.IND023.status).toBe("non_calculable");
    expect(indicators.IND023.explanation).toContain("Solde créditeur anormal");
  });

  it("marque le délai de stockage à vérifier lorsque les produits finis ou en-cours sont présents", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      variables: { V111: 20, V112: 10, V113: 5, V302: 30, V303: 0, V312: 12, V313: 2, V314: 2, V315: 1 },
    });
    expect(indicators.IND023.value).toBeCloseTo((35 / 47) * 360, 6);
    expect(indicators.IND023.status).toBe("a_verifier");
    expect(indicators.IND023.explanation).toContain("coût de production n'est pas isolé");
  });

  it("marque le délai de stockage à vérifier lorsqu'il repose uniquement sur le stock de clôture", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      openingBalancesComplete: false,
      variables: { V111: 20, V112: 10, V113: 0, V302: 30, V303: 0, V312: 12, V313: 2, V314: 2, V315: 1 },
    });
    expect(indicators.IND023.status).toBe("a_verifier");
    expect(indicators.IND023.explanation).toContain("faute de soldes d'ouverture complets");
  });

  it("propage les hypothèses de postes optionnels dans les dépendances SIG et CAF", () => {
    const period: FinancialPeriod = {
      variables: {},
      structurallyAbsentVariables: ["V351"],
      derivedVariableIds: ["V321", "V323", "V327", "V333", "V334", "V339", "V342", "V401"],
    };
    expect(isFinancialVariableAffectedByAssumptions("V342", period)).toBe(true);
    expect(isFinancialVariableAffectedByAssumptions("V401", period)).toBe(true);
  });

  it("calcule la rotation sur le stock moyen lorsque l'ouverture et la clôture sont complètes", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      openingBalancesComplete: true,
      openingVariables: { V111: 40, V112: 0, V113: 0 },
      variables: { V111: 100, V112: 0, V113: 0, V302: 100, V303: 0, V312: 0, V313: 0, V314: 0, V315: 0 },
    });
    expect(indicators.IND023.value).toBeCloseTo(252, 10);
    expect(indicators.IND023.status).toBe("calcule");
    expect(indicators.IND023.explanation).toContain("Stock moyen");
  });

  it("ne remplace pas des catégories de stock d'ouverture manquantes lorsque l'ouverture est déclarée complète", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 1,
      openingBalancesComplete: true,
      openingVariables: { V111: 12_000_000 },
      variables: {
        V111: 12_000_000, V112: 0, V113: 0,
        V302: 7_000_000, V303: 0, V312: 0, V313: 0, V314: 0, V315: 0,
        V115: 14_000_000, V217: 0, V310: 18_000_000,
        V218: 19_000_000, V114: 0,
      },
    });
    expect(indicators.IND023.value).toBeNull();
    expect(indicators.IND023.status).toBe("non_calculable");
    expect(indicators.IND026.value).toBeNull();
    expect(indicators.IND027.value).toBeNull();
    expect(indicators.IND023.explanation).toContain("Soldes d'ouverture déclarés complets");
  });

  it("bloque la durée de stockage lorsqu'un stock d'ouverture présente un solde créditeur anormal", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      openingBalancesComplete: true,
      openingVariables: { V111: -10, V112: 0, V113: 0 },
      variables: { V111: 100, V112: 0, V113: 0, V302: 100, V303: 0, V312: 0, V313: 0, V314: 0, V315: 0 },
    });
    expect(indicators.IND023.value).toBeNull();
    expect(indicators.IND023.status).toBe("non_calculable");
    expect(indicators.IND023.explanation).toContain("à l'ouverture ou à la clôture");
  });

  it("qualifie les ratios ROE, ROA et capacité de remboursement calculés sur une période mensuelle", () => {
    const indicators = calculateFinancialIndicators({
      periodType: "periodique",
      durationMonths: 1,
      variables: { V210: 250, V342: 50, V327: 100, V123: 1000, V214: 1200, V401: 100 },
    });
    expect(indicators.IND010.value).toBe(20);
    expect(indicators.IND010.status).toBe("a_verifier");
    expect(indicators.IND010.explanation).toContain("taux périodique non annualisé");
    expect(indicators.IND011.value).toBe(10);
    expect(indicators.IND011.status).toBe("a_verifier");
    expect(indicators.IND011.explanation).toContain("taux périodique non annualisé");
    expect(indicators.IND022.value).toBe(1);
    expect(indicators.IND022.status).toBe("a_verifier");
    expect(indicators.IND022.explanation).toContain("ne constitue pas une CAF annuelle constatée");
  });

  it("intègre la variation de stock des marchandises V303 dans le coût des stocks consommés", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      variables: { V111: 20, V112: 0, V113: 0, V302: 100, V303: 20, V312: 0, V313: 0, V314: 0, V315: 0 },
    });
    expect(indicators.IND023.value).toBeCloseTo((20 / 120) * 360, 6);
  });

  it("marque les ratios de liquidité et de BFR à vérifier en présence de soldes anormaux", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      variables: {
        V109: 100, V110: 0, V111: -10, V112: 0, V113: 0, V114: 0, V115: 10, V116: 0,
        V117: 10, V121: 20, V120: -5, V215: 150, V221: 30, V224: 0,
        V216: 0, V217: 0, V218: 10, V219: 0, V220: 0, V227: 0, V228: 0,
        V302: 100, V303: 0, V312: 0, V313: 0, V314: 0, V315: 0, V310: 100,
      },
    });
    expect(indicators.IND014.status).toBe("a_verifier");
    expect(indicators.IND016.status).toBe("a_verifier");
    expect(indicators.IND018.status).toBe("a_verifier");
    expect(indicators.IND019.status).toBe("a_verifier");
    expect(indicators.IND017.status).toBe("a_verifier");
    expect(indicators.IND020.status).toBe("a_verifier");
  });

  it("calcule le délai fournisseurs sur les achats et services facturés, hors variations de stocks", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      variables: {
        V218: 120, V114: 0, V302: 100, V303: 50, V312: 40, V313: 10,
        V314: 20, V315: 5, V316: 30, V317: 40,
      },
    });
    expect(indicators.IND025.value).toBeCloseTo((120 / 230) * 360, 6);
  });

  it("utilise le sous-total V214 défini par le référentiel financier FISFIN", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      variables: { V210: 1_000, V211: 100, V212: 0, V213: 900, V214: 1_000, V401: 100 },
    });
    expect(indicators.IND021.value).toBe(100);
    expect(indicators.IND022.value).toBe(10);
  });

  it("adapte les délais de rotation et la capacité de remboursement à une période mensuelle", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 1,
      openingBalancesComplete: true,
      openingVariables: { V111: 10, V112: 0, V113: 0, V115: 20, V217: 0, V218: 40, V114: 0 },
      variables: {
        V111: 10, V112: 0, V113: 0,
        V302: 100, V303: 0, V312: 0, V313: 0, V314: 0, V315: 0, V316: 0, V317: 0,
        V115: 20, V217: 0, V310: 100, V218: 40, V114: 0,
        V211: 1_200, V212: 0, V214: 1_200, V222: 0, V223: 0, V401: 100,
      },
    });
    expect(indicators.IND022.value).toBe(1);
    expect(indicators.IND023.value).toBe(3);
    expect(indicators.IND024.value).toBe(6);
    expect(indicators.IND025.value).toBe(12);
  });

  it("annualise les flux de CAF selon la durée réelle pour exprimer la capacité de remboursement en années", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 6,
      variables: { V211: 1_200, V212: 0, V214: 1_200, V222: 0, V223: 0, V401: 100 },
    });
    expect(indicators.IND022.value).toBe(6);
  });

  it("utilise les encours moyens nets lorsque les soldes d’ouverture sont disponibles", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      openingBalancesComplete: true,
      openingVariables: { V111: 100, V112: 0, V113: 0, V115: 100, V217: 0, V218: 200, V114: 0 },
      variables: {
        V111: 300, V112: 0, V113: 0,
        V302: 600, V303: 0, V312: 0, V313: 0, V314: 0, V315: 0, V316: 0, V317: 0,
        V115: 300, V217: 0, V310: 400, V218: 400, V114: 0,
      },
    });
    expect(indicators.IND023.value).toBe(120);
    expect(indicators.IND024.value).toBe(180);
    expect(indicators.IND025.value).toBe(180);

    expect(indicators.IND023.status).toBe("calcule");
    expect(indicators.IND024.status).toBe("a_verifier");
    expect(indicators.IND025.status).toBe("a_verifier");
  });

  it("bloque la durée de stockage si une catégorie reste créditrice malgré un stock total positif", () => {
    const indicators = calculateFinancialIndicators({
      variables: {
        V111: -10,
        V112: 50,
        V113: 0,
        V302: 30, V303: 0,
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
    expect(getReadableFinancialFormula("IND015")).toContain("Provisions financières à court terme");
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
    expect(indicators.IND017.value).toBeNull();
    expect(indicators.IND017.status).toBe("non_calculable");
  });

  it("traite un poste explicitement déclaré absent comme zéro sans réserve", () => {
    const period: FinancialPeriod = {
      variables: {
        V111: 10, V112: null, V113: 0, V114: 0, V115: 0, V116: 0,
        V217: 0, V218: 0, V219: 0, V220: 0, V110: 0, V216: 0,
      },
      structurallyAbsentVariables: ["V112", "V113", "V114", "V115", "V116", "V217", "V218", "V219", "V220", "V228"],
    };
    const indicators = calculateFinancialIndicators(period);
    expect(indicators.IND014.value).toBe(10);
    expect(indicators.IND014.status).toBe("calcule");
    expect(indicators.IND014.explanation).toContain("confirmés absents traités à zéro");
  });

  it("désactive la croissance si les exercices ne couvrent pas chacun 12 mois", () => {
    const indicators = calculateFinancialIndicators({ ...current, durationMonths: 9 }, previous);
    expect(indicators.IND001.status).toBe("non_applicable");
    expect(indicators.IND001.value).toBeNull();
  });

  it("désactive la croissance lorsque les métadonnées de période ne sont pas renseignées", () => {
    const { periodType: _currentType, ...currentWithoutType } = current;
    const { periodType: _previousType, ...previousWithoutType } = previous;
    const indicators = calculateFinancialIndicators(currentWithoutType, previousWithoutType);
    expect(indicators.IND001.status).toBe("non_applicable");
    expect(indicators.IND002.status).toBe("non_applicable");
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
  it("conserve le calcul lorsqu’une absence est explicitement confirmée", () => {
    const period: FinancialPeriod = {
      ...current,
      structurallyAbsentVariables: ["V112"],
    };
    const indicators = calculateFinancialIndicators(period, previous);
    expect(isFinancialVariableAffectedByAssumptions("IND014", period)).toBe(true);
    expect(indicators.IND003.status).toBe("calcule");
    expect(indicators.IND014.status).toBe("calcule");
  });

  it("ne propage pas de réserve lorsqu’une absence confirmée intervient dans un sous-total dérivé", () => {
    const period: FinancialPeriod = {
      ...current,
      structurallyAbsentVariables: ["V302"],
      derivedVariableIds: ["V304"],
    };
    const indicators = calculateFinancialIndicators(period, previous);
    expect(isFinancialVariableAffectedByAssumptions("IND003", period)).toBe(true);
    expect(indicators.IND003.status).toBe("calcule");
  });
});

describe("Vérification ciblée des postes déclarés absents", () => {
  it("ne marque pas comme incertain un indicateur utilisant un poste confirmé absent", () => {
    const period = {
      ...current,
      structurallyAbsentVariables: ["V112"],
    };
    const indicators = calculateFinancialIndicators(period, previous);
    expect(indicators.IND014.status).toBe("calcule");
    expect(indicators.IND013.status).toBe("calcule");
  });
});


describe("Comparaisons entre périodes", () => {
  it("traite les postes absents confirmés de N-1 comme des zéros documentés", () => {
    const currentPeriod: FinancialPeriod = {
      ...current,
      derivedVariableIds: ["V310"],
    };
    const previousPeriod: FinancialPeriod = {
      ...previous,
      structurallyAbsentVariables: ["V305"],
      derivedVariableIds: ["V310"],
    };
    const indicators = calculateFinancialIndicators(currentPeriod, previousPeriod);
    expect(indicators.IND001.status).toBe("calcule");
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

describe("FISFIN V1 balance bases for profitability and operating cycle", () => {
  it("uses average annual equity when N-1 is comparable and closing total assets for ROA", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V342: 50, V210: 250, V327: 100, V123: 1_000 },
      openingVariables: { V201: 10, V206: 20, V101: 50, V120: 50 },
      openingBalancesComplete: true,
      durationMonths: 12,
      periodType: "annuelle",
    }, {
      variables: { V342: 20, V210: 100, V327: 80, V123: 500 },
      durationMonths: 12,
      periodType: "annuelle",
    });
    expect(indicators.IND010.value).toBeCloseTo((50 / ((250 + 100) / 2)) * 100, 6);
    expect(indicators.IND011.value).toBe(10);
  });

  it("marks closing-only stock as requiring review even when N-1 is available", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V111: 20, V112: 10, V113: 5, V302: 30, V303: 0, V312: 12, V313: 2, V314: 2, V315: 1 },
      durationMonths: 12,
      periodType: "annuelle",
    }, {
      variables: { V111: 15, V112: 8, V113: 4 },
      durationMonths: 12,
      periodType: "annuelle",
    });
    expect(indicators.IND023.value).toBeCloseTo((35 / 47) * 360, 6);
    expect(indicators.IND023.status).toBe("a_verifier");
  });

  it("uses closing equity when no comparable annual N-1 is available", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V342: 50, V210: 250, V327: 100, V123: 1_000 },
      durationMonths: 12,
      periodType: "annuelle",
    });
    expect(indicators.IND010.value).toBe(20);
    expect(indicators.IND010.status).toBe("calcule");
  });
  it("marks closing-only stock as requiring review without a prior comparable year", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V111: 20, V112: 10, V113: 5, V302: 30, V303: 0, V312: 12, V313: 2, V314: 2, V315: 1 },
      durationMonths: 12,
      periodType: "annuelle",
    });
    expect(indicators.IND023.value).toBeCloseTo((35 / 47) * 360, 6);
    expect(indicators.IND023.status).toBe("a_verifier");
  });

  it("does not calculate client or supplier delays on balances that belong on the opposite side", () => {
    const indicators = calculateFinancialIndicators({
      variables: {
        V115: -5, V217: 0, V218: -10, V114: 0, V310: 100, V302: 50, V303: 0, V312: 10, V313: 0, V314: 0, V315: 0,
      },
      durationMonths: 12,
      periodType: "annuelle",
    });
    expect(indicators.IND024.status).toBe("non_applicable");
    expect(indicators.IND025.status).toBe("non_applicable");
  });

  it("does not calculate stock rotation when a stock category has a credit balance", () => {
    const indicators = calculateFinancialIndicators({
      variables: { V111: -10, V112: 30, V113: 0, V302: 30, V303: 0, V312: 12, V313: 2, V314: 2, V315: 1 },
      durationMonths: 12,
      periodType: "annuelle",
    });
    expect(indicators.IND023.value).toBeNull();
    expect(indicators.IND023.status).toBe("non_calculable");
  });

  it("refuse les durées non entières ou supérieures à douze mois pour les ratios annualisés", () => {
    for (const durationMonths of [0, 1.5, 13]) {
      const indicators = calculateFinancialIndicators({
        durationMonths,
        variables: {
          V214: 100, V401: 20,
          V111: 10, V112: 0, V113: 0,
          V302: 100, V303: 0, V312: 0, V313: 0, V314: 0, V315: 0,
          V115: 10, V217: 0, V310: 100, V218: 10, V114: 0, V316: 0, V317: 0,
        },
      });
      expect(indicators.IND022.value).toBeNull();
      expect(indicators.IND022.status).toBe("non_calculable");
      expect(indicators.IND023.value).toBeNull();
      expect(indicators.IND024.value).toBeNull();
      expect(indicators.IND025.value).toBeNull();
    }
  });

  it("déduit les avances clients et fournisseurs et utilise les encours moyens lorsque l'ouverture est disponible", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      openingBalancesComplete: true,
      openingVariables: { V115: 80, V217: 20, V218: 100, V114: 10 },
      variables: {
        V115: 120, V217: 20, V218: 140, V114: 20, V310: 360,
        V302: 100, V312: 0, V314: 0, V316: 0, V317: 0,
      },
    });
    expect(indicators.IND024.value).toBeCloseTo(((60 + 100) / 2 / 360) * 360, 6);
    expect(indicators.IND025.value).toBeCloseTo(((90 + 120) / 2 / 100) * 360, 6);
    expect(indicators.IND024.explanation).toContain("encours client net moyen");
    expect(indicators.IND025.explanation).toContain("encours fournisseur net moyen");
    expect(indicators.IND024.status).toBe("a_verifier");
    expect(indicators.IND025.status).toBe("a_verifier");
  });
});


describe("Contrôles des soldes d'ouverture IND024–IND025", () => {
  const validClosing = {
    V115: 120, V217: 20, V218: 140, V114: 20, V310: 360,
    V302: 100, V312: 0, V314: 0, V316: 0, V317: 0,
  };

  it("bloque le délai clients si les créances d'ouverture sont créditrices", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      openingBalancesComplete: true,
      openingVariables: { V115: -5, V217: 0, V218: 100, V114: 0 },
      variables: validClosing,
    });
    expect(indicators.IND024.value).toBeNull();
    expect(indicators.IND024.status).toBe("non_applicable");
    expect(indicators.IND024.explanation).toContain("à l'ouverture ou à la clôture");
  });

  it("bloque le délai clients si les avances reçues d'ouverture ont un solde anormal", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      openingBalancesComplete: true,
      openingVariables: { V115: 80, V217: -5, V218: 100, V114: 0 },
      variables: validClosing,
    });
    expect(indicators.IND024.value).toBeNull();
    expect(indicators.IND024.status).toBe("non_applicable");
  });

  it("bloque le délai fournisseurs si les dettes d'ouverture sont débitrices", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      openingBalancesComplete: true,
      openingVariables: { V115: 80, V217: 0, V218: -5, V114: 0 },
      variables: validClosing,
    });
    expect(indicators.IND025.value).toBeNull();
    expect(indicators.IND025.status).toBe("non_applicable");
    expect(indicators.IND025.explanation).toContain("à l'ouverture ou à la clôture");
  });

  it("bloque le délai fournisseurs si les avances versées d'ouverture ont un solde anormal", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      openingBalancesComplete: true,
      openingVariables: { V115: 80, V217: 0, V218: 100, V114: -5 },
      variables: validClosing,
    });
    expect(indicators.IND025.value).toBeNull();
    expect(indicators.IND025.status).toBe("non_applicable");
  });

  it("ne remplace pas des soldes d'ouverture manquants par les soldes de clôture lorsque l'ouverture est déclarée complète", () => {
    const indicators = calculateFinancialIndicators({
      durationMonths: 12,
      openingBalancesComplete: true,
      openingVariables: { V115: 80, V218: 100 },
      variables: validClosing,
    });
    expect(indicators.IND024.value).toBeNull();
    expect(indicators.IND024.status).toBe("non_calculable");
    expect(indicators.IND025.value).toBeNull();
    expect(indicators.IND025.status).toBe("non_calculable");
  });
});
