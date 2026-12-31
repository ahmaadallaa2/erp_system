import { describe, expect, it } from "vitest";
import { repBody, usualRep } from "../src/components/documents/RepField";
import type { Line } from "../src/components/documents/lines";
import { atOrBelowCost } from "../src/components/documents/money";
import type { Rep } from "../src/lib/refData";

const rep = (id: string, branch: string | null, is_active = true): Rep => ({ id, name: id, phone: "", user: null, user_name: null, branch, branch_name: null, is_active, customer_count: 0, can_edit: true });
const REPS = [rep("all", null), rep("jeddah", "J"), rep("closed", null, false)];

describe("the rep of a document", () => {
  it("is the one of the customer until somebody chooses", () => {
    expect(repBody(REPS, { sales_rep: null, usual_rep: "all" }, "R")).toEqual({ sales_rep: "all" });
    expect(repBody(REPS, { sales_rep: "", usual_rep: "all" }, "R")).toEqual({ sales_rep: null });
  });
  it("is left to the server when the rep of the customer is not known here", () => {
    expect(repBody(REPS, { sales_rep: null }, "R")).toEqual({});
    expect(repBody([], { sales_rep: "all" }, "R")).toEqual({});
  });
  it("follows the branch that is chosen after the customer", () => {
    const choice = { sales_rep: null, usual_rep: "jeddah" };
    expect(repBody(REPS, choice, "")).toEqual({ sales_rep: null });
    expect(repBody(REPS, choice, "J")).toEqual({ sales_rep: "jeddah" });
    expect(usualRep(REPS, "closed", "R")).toBe("");
  });
  it("is that of the invoice or the return, unless they are closed by now", () => {
    expect(repBody(REPS, { sales_rep: null, usual_rep: "all", document_rep: "jeddah" }, "J")).toEqual({ sales_rep: "jeddah" });
    expect(repBody(REPS, { sales_rep: null, usual_rep: "all", document_rep: "closed" }, "J")).toEqual({ sales_rep: "all" });
  });
  it("stays on a saved document after the rep was closed", () => {
    expect(repBody(REPS, { sales_rep: "closed" }, "R", "closed")).toEqual({ sales_rep: "closed" });
    expect(repBody(REPS, { sales_rep: "closed" }, "R")).toEqual({ sales_rep: null });
  });
});

describe("a price at or below cost", () => {
  const line = (price: string, discount = ""): Line => ({ key: price, product: { id: "p", name: "P", stocked: true }, quantity: "2", price, discount });
  const costs = new Map([["p", "10"]]);
  it("counts the discount of the line and of the document", () => {
    const [good, even, cut] = [line("11"), line("10"), line("11", "10")];
    expect([good, even, cut].map(atOrBelowCost([good, even, cut], "", costs))).toEqual([false, true, true]);
    expect(atOrBelowCost([good], "2", costs)(good)).toBe(true);
  });
  it("says nothing without a known cost or without a price", () => {
    expect(atOrBelowCost([line("1")], "", new Map())(line("1"))).toBe(false);
    expect(atOrBelowCost([line("")], "", costs)(line(""))).toBe(false);
  });
});
