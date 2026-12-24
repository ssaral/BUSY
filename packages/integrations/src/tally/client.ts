/**
 * Talking to a running TallyPrime over HTTP. The network call is passed in, so this code has no
 * I/O of its own. Used by the desktop app, because Tally runs on the customer's own PC.
 */
import { err, ok, type Result } from "@distro/core";
import { element, findAll, parseXml, writeXml, type XmlNode } from "../xml.ts";

export interface TallyAddress {
  readonly host: string;
  readonly port: number;
}
export const DEFAULT_TALLY_ADDRESS: TallyAddress = { host: "localhost", port: 9000 };

/** Sends a request body and returns the response text. Rejects when Tally cannot be reached. */
export type SendToTally = (url: string, body: string) => Promise<string>;

export type TallyError =
  | { readonly code: "TALLY_NOT_REACHABLE"; readonly message: string }
  | { readonly code: "TALLY_RESPONSE_INVALID"; readonly message: string }
  | { readonly code: "TALLY_REFUSED"; readonly messages: readonly string[] };

export interface ImportCounts {
  readonly created: number;
  readonly altered: number;
  readonly cancelled: number;
  readonly ignored: number;
}

/** Builds a request for one of Tally's reports or collections. */
export function exportRequest(request: {
  readonly type: "Data" | "Collection";
  readonly id: string;
  readonly variables?: Readonly<Record<string, string>>;
}): string {
  const variables = { SVEXPORTFORMAT: "XML (Data Interchange)", ...request.variables };
  return writeXml(
    element("ENVELOPE", [
      element("HEADER", [
        element("VERSION", "1"),
        element("TALLYREQUEST", "Export"),
        element("TYPE", request.type),
        element("ID", request.id),
      ]),
      element("BODY", [
        element("DESC", [
          element(
            "STATICVARIABLES",
            Object.entries(variables).map(([name, value]) => element(name, value)),
          ),
        ]),
      ]),
    ]),
  );
}

async function send(
  post: SendToTally,
  address: TallyAddress,
  body: string,
): Promise<Result<XmlNode, TallyError>> {
  let text: string;
  try {
    text = await post(`http://${address.host}:${address.port}`, body);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    return err({ code: "TALLY_NOT_REACHABLE", message });
  }
  const parsed = parseXml(text);
  if (!parsed.ok) return err({ code: "TALLY_RESPONSE_INVALID", message: parsed.error.code });
  const messages = ["LINEERROR", "ERRORMSG", "ERROR"]
    .flatMap((tag) => findAll(parsed.value, tag).map((n) => n.text))
    .filter((m) => m !== "");
  if (messages.length > 0) return err({ code: "TALLY_REFUSED", messages });
  if (findAll(parsed.value, "STATUS").some((s) => s.text === "0")) {
    return err({ code: "TALLY_REFUSED", messages: ["Tally reported a failure without a reason"] });
  }
  return ok(parsed.value);
}

/** Asks Tally for data. */
export function requestFromTally(
  post: SendToTally,
  request: Parameters<typeof exportRequest>[0],
  address = DEFAULT_TALLY_ADDRESS,
) {
  return send(post, address, exportRequest(request));
}

/** Sends an import file made by `exportMasters` or `exportVouchers`, and reads Tally's counts. */
export async function sendToTally(
  post: SendToTally,
  file: string,
  address = DEFAULT_TALLY_ADDRESS,
): Promise<Result<ImportCounts, TallyError>> {
  const response = await send(post, address, file);
  if (!response.ok) return response;
  const result = findAll(response.value, "CREATED").length > 0 ? response.value : undefined;
  if (!result) return err({ code: "TALLY_RESPONSE_INVALID", message: "No import counts" });
  const count = (tag: string) => {
    const text = findAll(result, tag)[0]?.text ?? "0";
    return /^\d{1,9}$/.test(text) ? Number(text) : 0;
  };
  const failed = count("ERRORS") + count("EXCEPTIONS");
  if (failed > 0)
    return err({ code: "TALLY_REFUSED", messages: [`${failed} records were not accepted`] });
  return ok({
    created: count("CREATED"),
    altered: count("ALTERED"),
    cancelled: count("CANCELLED"),
    ignored: count("IGNORED"),
  });
}
