/** Tally writes UTF-16 or UTF-8 depending on its settings; the first bytes say which. */
export function decodeTallyFile(bytes: Uint8Array): string {
  const [a, b] = bytes;
  const encoding =
    a === 0xff && b === 0xfe
      ? "utf-16le"
      : a === 0xfe && b === 0xff
        ? "utf-16be"
        : b === 0
          ? "utf-16le"
          : "utf-8";
  return new TextDecoder(encoding).decode(bytes);
}
