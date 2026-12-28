import { describe, expect, test } from "vitest";
import { currentLink, modulesFor } from "../src/components/nav";
import { can, canOpen, hasNoCompany, runsSystem, seesWholeCompany, worksWithoutCompany } from "../src/lib/access";
import { recordHref } from "../src/lib/records";

const pages = (permissions: string[]) => modulesFor({ permissions }).flatMap((m) => m.items.map((i) => i.href));

describe("the menu follows the permissions", () => {
  test("nobody sees salaries, owners or the log without the right to", () => {
    const seller = pages(["sales.invoice.view", "sales.invoice.create", "partners.partner.view", "inventory.product.view"]);
    expect(seller).toContain("/sales");
    expect(seller.filter((href) => /payroll|advances|employees|owners|activity|settings|accounting|journal/.test(href))).toEqual([]);
  });
  test("one right opens its own page only", () => {
    expect(pages(["core.activity.view"])).toContain("/activity");
    expect(pages(["core.activity.view"]).filter((href) => href.startsWith("/settings"))).toEqual([]);
    expect(pages(["payroll.advance.view"]).filter((href) => /payroll|employees/.test(href))).toEqual([]);
  });
  test("a module without pages is not there", () => expect(modulesFor({ permissions: [] }).map((m) => m.id)).toEqual(["dashboard", "assistant"]));
});

test("the marked link is the one with the parameters of the address", () => {
  const all = modulesFor(undefined);
  const at = (page: string, address: string) => {
    const [path, search = ""] = address.split("?");
    return currentLink(all, page, path, search)?.href;
  };
  expect(at("payments", "/payments?type=inbound&page=2")).toBe("/payments?type=inbound");
  expect(at("payments", "/payments")).toBe("/payments");
  expect(at("sales", "/sales/7f/edit")).toBe("/sales");
  expect(at("inventory", "/inventory/transactions/7f")).toBe("/inventory?tab=moves");
});

test("a record opens only for someone who may read its list", () => {
  expect(recordHref({ permissions: ["payroll.advance.view"] }, "advance", "1")).toBe("/advances/1");
  expect(recordHref({ permissions: [] }, "advance", "1")).toBeNull();
  expect(recordHref({ permissions: [] }, "unknown", "1")).toBeNull();
});

test("the scope of a user", () => {
  expect(can({ permissions: ["a"] }, "b")).toBe(false);
  expect(canOpen({ permissions: [] }, "payroll")).toBe(false);
  expect(seesWholeCompany({ access: "", user: { branch_id: "b", company_wide: true } })).toBe(true);
  expect(seesWholeCompany({ access: "", user: { branch_id: "b" } })).toBe(false);
  expect(hasNoCompany({ access: "", user: { company_id: null } })).toBe(true);
});

describe("system administration", () => {
  const root = { company_id: null, permissions: ["core.system.manage"] };
  test("someone without a company has its page, and none of a company", () => {
    expect(modulesFor(root).map((m) => m.id)).toEqual(["system"]);
    expect(modulesFor({ company_id: null, permissions: [] })).toEqual([]);
    expect(worksWithoutCompany("system") && worksWithoutCompany("profile")).toBe(true);
    expect(worksWithoutCompany("sales")).toBe(false);
  });
  test("a company admin does not see it", () => {
    expect(pages(["users.user.manage", "core.company.edit"])).not.toContain("/system");
    expect(runsSystem({ company_id: "c", permissions: ["users.user.manage"] })).toBe(false);
    expect(runsSystem(root)).toBe(true);
  });
});
