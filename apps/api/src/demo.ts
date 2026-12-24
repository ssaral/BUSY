/**
 * `pnpm demo`: a filled company to click through on your own computer. The database lives in
 * memory, so nothing needs installing and everything is gone when it stops. Never for real books.
 */
import { pathToFileURL } from "node:url";
import type { DocumentInput } from "./schemas.ts";
import { day, openBooks, PASSWORD, startTestApi, type TestApi } from "./testing.ts";

export const DEMO_EMAIL = "demo@example.com";
const WEB = "http://localhost:5173";

const id = () => crypto.randomUUID();

/** Starts the API without listening, with two months of made-up trade. */
export async function createDemo(): Promise<TestApi> {
  const api = await startTestApi({ webOrigin: WEB });
  const { company, ids } = await openBooks(api.browser(WEB).client, DEMO_EMAIL);
  const post = (input: DocumentInput) => company.post(id(), input, id());
  const goods = (pieces: number, rupees: number) => ({
    lineId: id(),
    itemId: ids.soap,
    unitId: ids.pcs,
    godownId: ids.main,
    quantity: pieces * 1000,
    rate: rupees * 10_000,
  });
  const invoice = (type: "sales" | "purchase", date: string, pieces: number, rupees: number) =>
    post({
      form: "invoice",
      content: {
        type,
        date: day(date),
        partyLedgerId: type === "sales" ? ids.customer : ids.supplier,
        tradingLedgerId: type === "sales" ? ids.sales : ids.purchase,
        items: [goods(pieces, rupees)],
        ...(type === "purchase" ? { reference: `SF/${date.slice(5)}` } : {}),
      },
    } as DocumentInput);
  await invoice("purchase", "2026-04-02", 1000, 50);
  await invoice("purchase", "2026-05-04", 600, 52);
  for (let i = 0; i < 24; i++) {
    const date = `2026-${i < 12 ? "04" : "05"}-${String(5 + (i % 12) * 2).padStart(2, "0")}`;
    await invoice("sales", date, 20 + ((i * 7) % 30), 80);
  }
  await post({
    form: "voucher",
    content: {
      type: "receipt",
      date: day("2026-05-30"),
      partyLedgerId: ids.customer,
      lines: [
        { ledgerId: ids.cash, side: "Dr", amount: 2_500_000 },
        {
          ledgerId: ids.customer,
          side: "Cr",
          amount: 2_500_000,
          bills: [{ kind: "onAccount", amount: 2_500_000 }],
        },
      ],
    },
  } as DocumentInput);
  return api;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { app } = await createDemo();
  // This computer only.
  await app.listen({ port: 3000, host: "127.0.0.1" });
  console.log(`Open ${WEB} and sign in as ${DEMO_EMAIL} with the password: ${PASSWORD}`);
}
