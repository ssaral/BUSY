import { describe, expect, it } from "vitest";
import { requestFromTally, type SendToTally, sendToTally } from "./client.ts";

const replying =
  (body: string): SendToTally =>
  async () =>
    body;

describe("Tally HTTP client", () => {
  it("posts a request for a report to the configured address", async () => {
    const sent: string[] = [];
    const post: SendToTally = async (url, body) => {
      sent.push(url, body);
      return "<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER></ENVELOPE>";
    };
    const variables = { SVCURRENTCOMPANY: "R&D Traders" };
    const address = { host: "127.0.0.1", port: 9001 };
    const result = await requestFromTally(
      post,
      { type: "Data", id: "Trial Balance", variables },
      address,
    );
    expect(result.ok).toBe(true);
    expect(sent[0]).toBe("http://127.0.0.1:9001");
    expect(sent[1]).toContain("<ID>Trial Balance</ID>");
    expect(sent[1]).toContain("<SVCURRENTCOMPANY>R&amp;D Traders</SVCURRENTCOMPANY>");
  });

  it("reads Tally's counts after an import", async () => {
    const reply = "<RESPONSE><CREATED>3</CREATED><ALTERED>1</ALTERED><ERRORS>0</ERRORS></RESPONSE>";
    expect(await sendToTally(replying(reply), "<ENVELOPE/>")).toEqual({
      ok: true,
      value: { created: 3, altered: 1, cancelled: 0, ignored: 0 },
    });
  });

  it("never reports success when Tally refused something", async () => {
    const line =
      "<RESPONSE><CREATED>0</CREATED><LINEERROR>Ledger 'X' does not exist!</LINEERROR></RESPONSE>";
    expect(await sendToTally(replying(line), "")).toEqual({
      ok: false,
      error: { code: "TALLY_REFUSED", messages: ["Ledger 'X' does not exist!"] },
    });
    const count = "<RESPONSE><CREATED>1</CREATED><EXCEPTIONS>2</EXCEPTIONS></RESPONSE>";
    expect(await sendToTally(replying(count), "")).toMatchObject({ ok: false });
    expect(await sendToTally(replying("<RESPONSE>Hello</RESPONSE>"), "")).toMatchObject({
      ok: false,
    });
  });

  it("explains when Tally is not running or answers nonsense", async () => {
    const down: SendToTally = async () => {
      throw new Error("connect refused");
    };
    expect(await sendToTally(down, "")).toMatchObject({ error: { code: "TALLY_NOT_REACHABLE" } });
    expect(await sendToTally(replying("oops"), "")).toMatchObject({
      error: { code: "TALLY_RESPONSE_INVALID" },
    });
  });
});
