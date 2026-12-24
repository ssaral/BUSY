import { expect, it } from "vitest";
import { createDemo, DEMO_EMAIL } from "./demo.ts";
import { day, PASSWORD } from "./testing.ts";

it("fills a demo company whose books balance and whose stock never runs out", async () => {
  const api = await createDemo();
  const { client } = api.browser("http://localhost:5173");
  const { organisations } = await client.signIn({ email: DEMO_EMAIL, password: PASSWORD });
  const org = organisations[0]?.id ?? "";
  const [first] = await client.organisation(org).companies();
  const books = client.company(org, first?.company.id ?? "");
  const period = { from: day("2026-04-01"), to: day("2027-03-31") };
  const sheet = await books.report("balanceSheet", period);
  expect(sheet.totalAssets).toBe(sheet.totalLiabilities);
  expect(await books.report("negativeStock", period)).toEqual([]);
  expect((await books.documents({ ...period, limit: 100 })).length).toBe(27);
  await api.close();
});
