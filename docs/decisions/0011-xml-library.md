# 0011: fast-xml-parser for reading Tally and BUSY files

- **Status:** Accepted
- **Date:** 2026-12-24
- **Stage / task:** S3.01

## Context

Tally and BUSY exchange data as XML. The files can be large, may be UTF-8 or UTF-16, and sometimes contain characters that strict XML forbids. The same code must run on the server and later inside the desktop app.

## Decision

Read XML with **fast-xml-parser** (plain JavaScript, no native code), with number parsing and entity expansion turned off, so amounts stay as exact text. Write XML with a small serializer of our own, because Tally cares about element order and we want full control of it.

## Alternatives considered

- **libxml2 bindings:** native code, which is harder to ship inside the desktop app.
- **sax or saxes:** good for streaming, but we would have to write the tree building ourselves. Worth another look if files grow beyond a few hundred megabytes.

## Consequences

- Control characters and encodings are handled before parsing, in one helper.
- Every amount and quantity is parsed by our own exact code, never by the XML library.
