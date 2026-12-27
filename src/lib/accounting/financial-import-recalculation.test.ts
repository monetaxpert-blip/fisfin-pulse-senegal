import { describe, expect, it } from "vitest";
import { getConfirmedStructurallyAbsentVariables, hasExplicitCompletenessConfirmation, isMonthlySourceReadyForConsolidation } from "./financial-import-recalculation";

describe("monthly source readiness for fiscal-year consolidation", () => {
  it("does not infer missing-account confirmation from an old ready snapshot", () => {
    expect(hasExplicitCompletenessConfirmation({ financialSnapshot: { engineVersion: "1.3.1", ready: true } })).toBe(false);
    expect(hasExplicitCompletenessConfirmation({ completenessConfirmed: true })).toBe(true);
    expect(hasExplicitCompletenessConfirmation({ completenessConfirmed: false })).toBe(false);
  });
  it("never applies a partial absent-post list without explicit completeness confirmation", () => {
    expect(getConfirmedStructurallyAbsentVariables({
      completenessConfirmed: false,
      structurallyAbsentVariables: ["V301", "V302"],
    })).toEqual([]);
    expect(getConfirmedStructurallyAbsentVariables({
      completenessConfirmed: true,
      structurallyAbsentVariables: ["V301", "V302"],
    })).toEqual(["V301", "V302"]);
  });

  it("accepts the expected absence of account 12 and balance totals depending on it", () => {
    expect(isMonthlySourceReadyForConsolidation(
      true,
      [],
      [],
      ["V207", "V210", "V215", "V226"],
    )).toBe(true);
  });

  it("blocks missing direct variables and unrelated missing derived totals", () => {
    expect(isMonthlySourceReadyForConsolidation(true, [], ["V350"], ["V207"])).toBe(false);
    expect(isMonthlySourceReadyForConsolidation(true, [], [], ["V107", "V207"])).toBe(false);
  });

  it("blocks failed aggregation and critical accounting controls", () => {
    expect(isMonthlySourceReadyForConsolidation(false, [], [], ["V207"])).toBe(false);
    expect(isMonthlySourceReadyForConsolidation(true, ["CTRL001"], [], ["V207"])).toBe(false);
    expect(isMonthlySourceReadyForConsolidation(true, ["L02"], [], ["V207"])).toBe(false);
    expect(isMonthlySourceReadyForConsolidation(true, ["N07"], [], ["V207"])).toBe(false);
  });
});
