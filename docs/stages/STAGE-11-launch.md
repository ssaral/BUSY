# Stage 11: Pilot hardening and launch

**Goal:** make the product safe, supportable and sellable, and run three pilot distributors on live books for a full month. This reaches **Milestone M5, launch**.

## Checklist

### Infrastructure and operations

- [ ] **S11.01** Production infrastructure in an India region defined as code; separate staging environment; secrets in a secrets manager, never in the repo
- [ ] **S11.02** Monitoring: error tracking, uptime checks, slow-query alerts, sync backlog alerts; on-call contact (you) via phone/WhatsApp
- [ ] **S11.03** Backups verified by a monthly restore drill (runbook from S4.12)

### Security and privacy

- [ ] **S11.04** Security review: authentication, session handling, RLS, permission checks on every endpoint, OWASP top 10, dependency audit; fix findings
- [ ] **S11.05** DPDP Act readiness: privacy notice, consent for location and contacts, data retention policy, data export and deletion for a customer, breach response plan. Verify current DPDP rules at the time (they were still being phased in) and get legal review (human)
- [ ] **S11.06** MCA audit-trail requirements confirmed with the CA against S4.09

### Customer journey

- [ ] **S11.07** Onboarding: sign-up, company creation, import from Tally or BUSY (Stages 3 and 10) or opening balances and opening stock entry
- [ ] **S11.08** Subscription billing (plans, invoices for our own customers, payment gateway); GST on our own invoices
- [ ] **S11.09** Help docs and in-app help for the top 30 tasks; support channel (WhatsApp Business)
- [ ] **S11.10** CA partner program basics: free auditor access for a customer's CA

### Pilots

- [ ] **S11.11** (human) Three pilot distributors live for one full month, Tally kept in parallel as a safety net
- [ ] **S11.12** Weekly reconciliation against their Tally books during the pilot (Stage 3 harness)
- [ ] **S11.13** (human) Pricing decided from pilot feedback

## Exit criteria

- Three pilots complete a month with books matching Tally and no data loss.
- No open critical security findings.
