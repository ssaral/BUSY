/** Reading and writing XML the way Tally and BUSY use it (ADR 0011). */
import { err, ok, type Result } from "@distro/core";
import { XMLParser } from "fast-xml-parser";

export interface XmlNode {
  readonly tag: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: readonly XmlNode[];
  /** Text directly inside this element, trimmed and decoded. */
  readonly text: string;
}

export type XmlError =
  | { readonly code: "XML_INVALID"; readonly message: string }
  | { readonly code: "XML_DOCTYPE_NOT_ALLOWED" };

/** Turns file bytes into text. Tally writes UTF-8 or UTF-16, with or without a byte order mark. */
export function decodeXmlBytes(bytes: Uint8Array): string {
  const [a, b] = bytes;
  const encoding =
    (a === 0xff && b === 0xfe) || (a === 0x3c && b === 0)
      ? "utf-16le"
      : (a === 0xfe && b === 0xff) || (a === 0 && b === 0x3c)
        ? "utf-16be"
        : "utf-8";
  return new TextDecoder(encoding).decode(bytes);
}

const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** Characters XML 1.0 forbids. Tally marks some built-in values with one, as in "&#4; Primary". */
const isForbidden = (code: number) =>
  (code < 32 && code !== 9 && code !== 10 && code !== 13) ||
  (code >= 0xd800 && code <= 0xdfff) ||
  code === 0xfffe ||
  code === 0xffff ||
  code > 0x10ffff;

function clean(text: string): string {
  const decoded = text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (!name.startsWith("#")) return NAMED[name.toLowerCase()] ?? whole;
    const hex = name[1] === "x" || name[1] === "X";
    const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    return isForbidden(code) ? "" : String.fromCodePoint(code);
  });
  return Array.from(decoded)
    .filter((c) => {
      const code = c.codePointAt(0) ?? 0;
      return code >= 32 || code === 9 || code === 10 || code === 13;
    })
    .join("")
    .trim();
}

type RawNode = Record<string, unknown>;

function convert(raw: RawNode): XmlNode | undefined {
  const tag = Object.keys(raw).find((key) => key !== ":@");
  if (tag === undefined || tag === "#text" || tag.startsWith("?")) return undefined;
  const content = raw[tag] as RawNode[];
  const attributes: Record<string, string> = Object.create(null);
  for (const [name, value] of Object.entries((raw[":@"] ?? {}) as Record<string, unknown>)) {
    attributes[name] = clean(String(value));
  }
  const text = content.map((c) => ("#text" in c ? String(c["#text"]) : "")).join("");
  return {
    tag,
    attributes,
    children: content.flatMap((c) => convert(c) ?? []),
    text: clean(text),
  };
}

/**
 * Parses XML into a plain tree. Every value stays as text, so amounts are never turned into
 * floating-point numbers. Document types are refused, which rules out entity attacks.
 */
export function parseXml(input: string): Result<XmlNode, XmlError> {
  if (/<!(DOCTYPE|ENTITY)/i.test(input)) return err({ code: "XML_DOCTYPE_NOT_ALLOWED" });
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: "",
    parseTagValue: false,
    parseAttributeValue: false,
    processEntities: false,
    trimValues: false,
  });
  try {
    const roots = (parser.parse(input, true) as RawNode[]).flatMap((n) => convert(n) ?? []);
    const [root] = roots;
    return root && roots.length === 1
      ? ok(root)
      : err({ code: "XML_INVALID", message: "Expected exactly one root element" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read the XML";
    return err({ code: "XML_INVALID", message });
  }
}

/** Direct children with a tag. */
export function childrenOf(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((c) => c.tag === tag);
}

export function childOf(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((c) => c.tag === tag);
}

/** Text of a child, or undefined when it is missing or empty. Tally writes many empty tags. */
export function textOf(node: XmlNode, tag: string): string | undefined {
  const text = childOf(node, tag)?.text;
  return text === undefined || text === "" ? undefined : text;
}

/** Every element with a tag, at any depth, in document order. */
export function findAll(node: XmlNode, tag: string): XmlNode[] {
  const found: XmlNode[] = [];
  const waiting: XmlNode[] = [node];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    if (next.tag === tag) found.push(next);
    // One by one: a very wide file has more children than a call can take as arguments.
    for (let i = next.children.length - 1; i >= 0; i--) {
      const child = next.children[i];
      if (child) waiting.push(child);
    }
  }
  return found;
}

/** An element to write: text, or child elements. Undefined and false children are left out. */
export type XmlContent = string | readonly (XmlNode | undefined | false)[];

export function element(
  tag: string,
  content: XmlContent = "",
  attributes: Readonly<Record<string, string>> = {},
): XmlNode {
  return typeof content === "string"
    ? { tag, attributes, children: [], text: content }
    : { tag, attributes, children: content.filter((c) => typeof c === "object"), text: "" };
}

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};
const escapeText = (text: string) =>
  clean(text.replace(/&/g, "&amp;")).replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

/** Writes a tree as indented XML. */
export function writeXml(node: XmlNode, indent = ""): string {
  const attributes = Object.entries(node.attributes)
    .map(([name, value]) => ` ${name}="${escapeText(value)}"`)
    .join("");
  const open = `${indent}<${node.tag}${attributes}`;
  if (node.children.length === 0) {
    return node.text === "" ? `${open}/>` : `${open}>${escapeText(node.text)}</${node.tag}>`;
  }
  const inside = node.children.map((c) => writeXml(c, `${indent} `)).join("\n");
  return `${open}>\n${inside}\n${indent}</${node.tag}>`;
}
