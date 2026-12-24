# 0013: React, Vite and TanStack for the office app

- **Status:** Accepted
- **Date:** 2026-12-24
- **Stage / task:** S5.01

## Context

The office app must be driven entirely from the keyboard, feel instant on low-end PCs, and later run inside the desktop app against a local database.

## Decision

- **React** with **Vite**; **TanStack Router** for typed routes, **TanStack Query** for server data and **TanStack Virtual** for long lists.
- Our own small set of components in `packages/ui`, with plain CSS and design tokens. No component library.
- Screens talk to one data client interface, so the desktop app can swap the API for its local store.
- PDFs are made in the browser with **pdf-lib**, and Excel files with **write-excel-file**.

## Alternatives considered

- **A component library (MUI, Ant Design):** built for the mouse, heavy, and hard to bend to Enter-moves-to-next-field entry.
- **Next.js:** server rendering brings nothing to a signed-in office tool and complicates the desktop app.

## Consequences

- We own keyboard behaviour and accessibility, and must test both.
- pdf-lib's built-in fonts have no rupee sign, so PDFs print "Rs." until we ship a font.
