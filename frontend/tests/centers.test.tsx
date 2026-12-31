import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { CenterField, centerOptions } from "../src/components/documents/CenterField";
import { LangProvider } from "../src/lib/i18n";
import type { CostCenter } from "../src/lib/refData";

const center = (id: string, name: string, is_active = true): CostCenter => ({ id, code: id, name, parent: null, parent_name: null, is_active });

describe("the cost center of a document", () => {
  test("a company without centers sees no field", () => {
    render(<LangProvider><CenterField centers={[]} value="" onChange={() => {}} /></LangProvider>);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  test("a closed center is offered only to the draft that has it", () => {
    const all = [center("10", "Shops"), center("20", "Works", false)];
    expect(centerOptions(all, "").map((o) => o.label)).toEqual(["10 Shops"]);
    expect(centerOptions(all, "20").map((o) => o.label)).toEqual(["10 Shops", "20 Works"]);
  });

  test("choosing one, and none", () => {
    const pick = vi.fn();
    render(<LangProvider><CenterField centers={[center("10", "Shops")]} value="10" onChange={pick} /></LangProvider>);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } });
    expect(pick).toHaveBeenCalledWith("");
  });
});
