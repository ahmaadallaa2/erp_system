import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, test } from "vitest";
import { fill, mustName, readNumbers, sameNumber, type LotEntry, type Tracked } from "../src/components/documents/lots";
import { LotsText } from "../src/components/documents/LotsText";
import { LotsField } from "../src/components/documents/LotsField";
import { serverText } from "../src/lib/serverText";
import { LangProvider } from "../src/lib/i18n";
import { serve, signIn } from "./helpers";

const HELD: LotEntry[] = [{ number: "SN-1", quantity: "1.00" }, { number: "SN-2", quantity: "1.00" }];
let named: LotEntry[] = [];

/** The field of a line that sells two phones, or gives them back. */
function open(tracking: "serial" | "batch", from?: LotEntry[]) {
  signIn();
  const calls = serve(({ path }) => [200, path.includes("/lots/available/") ? HELD : {}]);
  const Page = () => {
    const [lots, setLots] = useState<LotEntry[]>([]);
    named = lots;
    return <LotsField product={{ id: "phone", name: "Phone", tracking, tracked_on: "both" }} move="OUT" warehouse="main" needed={200n} lots={lots} onChange={setLots} from={from} />;
  };
  render(<LangProvider><Page /></LangProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Phone/ }));
  return calls;
}

beforeEach(() => localStorage.setItem("wethaq.lang", "en"));

describe("the numbers of a line", () => {
  test("a scanned number is ticked, whatever its letters", async () => {
    const calls = open("serial");
    const find = await screen.findByPlaceholderText(/scan/i);
    for (const number of ["sn-2", "SN-1"]) {
      fireEvent.change(find, { target: { value: number } });
      fireEvent.keyDown(find, { key: "Enter" });
    }
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(named.map((l) => l.number)).toEqual(["SN-2", "SN-1"]));
    // It asks for the product and the warehouse of the line.
    expect(calls.map((c) => c.path).find((p) => p.includes("available"))).toMatch(/product=phone&warehouse=main/);
  });

  test("goods that come back are chosen from the invoice, and nothing is suggested", async () => {
    const calls = open("serial", [HELD[1]]);
    expect(await screen.findByRole("checkbox", { name: "SN-2" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "SN-1" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Choose for me" })).toBeNull();
    expect(calls.some((c) => c.path.includes("available"))).toBe(false);
  });

  test("pasted numbers are there once, and a batch fills what is needed", () => {
    expect(readNumbers("A1, a1\nB2،C3")).toEqual(["a1", "B2", "C3"]);
    expect(sameNumber(" sn-1", "SN-1")).toBe(true);
    expect(fill([{ number: "M1", quantity: "3.00" }, { number: "M2", quantity: "5.00" }], 400n).map((l) => [l.number, l.quantity])).toEqual([["M1", "3.00"], ["M2", "1.00"]]);
  });

  test("when a number must be written", () => {
    const p = (tracked_on: Tracked["tracked_on"]): Tracked => ({ tracking: "batch", tracked_on });
    expect([mustName(p("in"), "OUT"), mustName(p("in"), "IN"), mustName(p("out"), "OUT"), mustName({}, "OUT")]).toEqual([false, true, true, false]);
  });

  test("an Arabic date beside a Latin number keeps its order", () => {
    localStorage.setItem("wethaq.lang", "ar");
    const { container } = render(<LangProvider><LotsText serial={false} lots={[{ number: "B-1", quantity: "4", expires_on: "2027-01-10" }]} /></LangProvider>);
    expect([...container.querySelectorAll("bdi bdi")].map((part) => part.textContent)).toEqual(["B-1", "10 يناير 2027"]);
    // What is copied is the number, with nothing hidden in it.
    expect(container.textContent).toBe("B-1 (4، 10 يناير 2027)");
    expect(readNumbers("\u2068RB-1\u2069، \u200eRB-2")).toEqual(["RB-1", "RB-2"]);
    expect(serverText((_, v) => String(v?.[3]), "The batch 'B' of 'Milk' expired on 2026-12-20.")).toBe("\u20682026\u201112\u201120\u2069");
  });

  test("a message about quantities has one full stop", () => {
    const said = serverText((_, v) => `${v?.[2]} ${v?.[3]}`, "The serial numbers of 'Phone' are for 2, and the quantity is 3.");
    expect(said).toBe("2 3");
  });
});
