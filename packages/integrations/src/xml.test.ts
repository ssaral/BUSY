import { describe, expect, it } from "vitest";
import { childrenOf, decodeXmlBytes, element, findAll, parseXml, textOf, writeXml } from "./xml.ts";

const parse = (xml: string) => {
  const result = parseXml(xml);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
};

describe("reading XML", () => {
  it("keeps every value as text, exactly as written", () => {
    const node = parse("<A><AMOUNT>-0100.10</AMOUNT><EMPTY/><BLANK> </BLANK></A>");
    expect(textOf(node, "AMOUNT")).toBe("-0100.10");
    expect(textOf(node, "EMPTY")).toBeUndefined();
    expect(textOf(node, "BLANK")).toBeUndefined();
    expect(textOf(node, "MISSING")).toBeUndefined();
  });

  it("keeps .LIST and prefixed tag names, and their order", () => {
    const node = parse(
      `<V><X.LIST><N>1</N></X.LIST><UDF:Y A="q">z</UDF:Y><X.LIST><N>2</N></X.LIST></V>`,
    );
    expect(childrenOf(node, "X.LIST").map((x) => textOf(x, "N"))).toEqual(["1", "2"]);
    expect(findAll(node, "UDF:Y")[0]?.attributes.A).toBe("q");
  });

  it("removes the control characters Tally uses as markers", () => {
    expect(parse("<P>&#4; Primary</P>").text).toBe("Primary");
    expect(parse("<P>\u0004 Not Applicable</P>").text).toBe("Not Applicable");
  });

  it("decodes escaped text once only", () => {
    expect(parse("<P>A &amp; B &lt;C&gt; &amp;amp; &#2309;</P>").text).toBe("A & B <C> &amp; अ");
  });

  it("reads UTF-8 and UTF-16 files", () => {
    const text = "<P>नमस्ते</P>";
    const utf16 = new Uint8Array(Buffer.from(`\ufeff${text}`, "utf16le"));
    expect(parse(decodeXmlBytes(utf16)).text).toBe("नमस्ते");
    expect(parse(decodeXmlBytes(new Uint8Array(Buffer.from(text, "utf16le")))).text).toBe("नमस्ते");
    expect(parse(decodeXmlBytes(new TextEncoder().encode(text))).text).toBe("नमस्ते");
  });

  it("refuses document types, which could hide entity attacks", () => {
    const bomb = `<!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>`;
    expect(parseXml(bomb)).toEqual({ ok: false, error: { code: "XML_DOCTYPE_NOT_ALLOWED" } });
  });

  it("reports broken files instead of throwing", () => {
    for (const bad of ["", "hello", "<A><B></A>", "<A></A><B></B>"]) {
      expect(parseXml(bad)).toMatchObject({ ok: false, error: { code: "XML_INVALID" } });
    }
  });

  it("is not confused by tags named like object internals", () => {
    expect(parseXml(`<A __proto__="x"/>`).ok).toBe(false);
    // The parser renames these, so they can never reach an object's own methods.
    expect(parse("<A><toString>1</toString></A>").children[0]?.text).toBe("1");
  });
});

describe("writing XML", () => {
  it("escapes text and reads back the same", () => {
    const node = element("A", [
      element("NAME", `R&D <"Co's"> &amp;`, { TYPE: `a"b` }),
      element("NONE"),
      false,
      undefined,
    ]);
    expect(parse(writeXml(node))).toEqual(node);
  });

  it("drops characters that XML does not allow", () => {
    expect(writeXml(element("A", "x\u0004y"))).toBe("<A>xy</A>");
  });
});

describe("a very wide file", () => {
  it("is searched without running out of room", () => {
    const parsed = parseXml(`<A>${"<B/>".repeat(200_000)}</A>`);
    if (!parsed.ok) throw new Error("not read");
    expect(findAll(parsed.value, "B")).toHaveLength(200_000);
  });
});
