# 0006: Per-device voucher number series

- **Status:** Accepted
- **Date:** 2026-12-11
- **Stage / task:** S1.11, S6.02

## Context

GST rules require tax invoice numbers to be unique within a financial year and issued in a consecutive series, within a maximum length (16 characters at the time of writing; re-verify in `compliance/gst.md`). Two offline devices sharing one series would issue the same number.

## Decision

Each device that can create numbered vouchers gets its own series prefix per voucher type when it is registered, for example `D1/26-27/0001` for device 1. Numbers are consecutive within each series. The number generator is a pure function in `packages/core` taking the last used number and returning the next. Online-only users (web app) use a server-side series. Cancelled numbers are never reused.

## Alternatives considered

- **Assign numbers on sync:** the invoice printed and handed to the customer offline would have no number. Not acceptable.
- **Pre-allocated number blocks per device:** more complex, leaves gaps when a block is unused.

## Consequences

- Users see several series; reports and GSTR-1's document summary must list each series separately.
- The CA must confirm the format meets current rules (S1.20).
