/** Creating a company, and its settings. */
import {
  type Company,
  DEFAULT_FEATURES,
  financialYearPeriod,
  financialYearStart,
  GST_STATES,
  MAX_LOGO_LENGTH,
  validateCompany,
} from "@distro/core";
import {
  ActionButton,
  CheckField,
  DateField,
  EntryForm,
  Notice,
  SelectField,
  TextField,
} from "@distro/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { explain, explainReason } from "../messages.ts";
import { Problems, Screen } from "../parts.tsx";
import { todayInIndia, useWorkspace } from "../workspace.tsx";

type Settings = Omit<Company, "id">;

/** Reads a chosen picture as a data URL. */
const readPicture = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export function CompanyForm(props: {
  readonly initial?: Settings;
  readonly save: (settings: Settings) => Promise<unknown>;
  readonly done?: string;
}) {
  const { initial, save, done } = props;
  const today = todayInIndia();
  const [draft, setDraft] = useState<Settings>(
    () =>
      initial ?? {
        legalName: "",
        registrationType: "regular",
        stateCode: "",
        booksBeginOn: financialYearPeriod(financialYearStart(today)).from,
        baseCurrency: "INR",
        features: DEFAULT_FEATURES,
        roundInvoiceTotals: true,
      },
  );
  const [problems, setProblems] = useState<readonly string[]>([]);
  const saving = useMutation({ mutationFn: save, onError: (error) => setProblems(explain(error)) });
  const set = (change: Partial<Record<keyof Settings, unknown>>) =>
    setDraft(
      (d) =>
        Object.fromEntries(
          Object.entries({ ...d, ...change }).filter(([, v]) => v !== "" && v !== undefined),
        ) as unknown as Settings,
    );
  const accept = () => {
    const complete = {
      ...draft,
      legalName: draft.legalName ?? "",
      stateCode: draft.stateCode ?? "",
    };
    const checked = validateCompany({ ...complete, id: "" });
    setProblems(checked.ok ? [] : checked.error.map(explainReason));
    if (checked.ok) saving.mutate(complete);
  };
  return (
    <EntryForm label="Company" onAccept={accept} busy={saving.isPending}>
      <TextField
        label="Legal name"
        value={draft.legalName ?? ""}
        onChange={(legalName) => set({ legalName })}
      />
      <TextField
        label="Trade name"
        value={draft.tradeName ?? ""}
        onChange={(tradeName) => set({ tradeName })}
        hint="Printed on invoices when given"
      />
      <TextField
        label="Address"
        value={draft.address ?? ""}
        onChange={(address) => set({ address })}
        maxLength={1000}
        lines={3}
      />
      <TextField
        label="Phone"
        value={draft.phone ?? ""}
        onChange={(phone) => set({ phone })}
        maxLength={50}
      />
      <TextField label="Email" value={draft.email ?? ""} onChange={(email) => set({ email })} />
      <SelectField
        label="GST registration"
        value={draft.registrationType}
        onChange={(registrationType) =>
          set({
            registrationType,
            ...(registrationType === "unregistered" ? { gstin: undefined } : {}),
          })
        }
        options={[
          { value: "regular", label: "Regular" },
          { value: "composition", label: "Composition" },
          { value: "unregistered", label: "Unregistered" },
        ]}
      />
      {draft.registrationType === "unregistered" ? null : (
        <TextField
          label="GSTIN"
          value={draft.gstin ?? ""}
          maxLength={15}
          onChange={(v) => {
            const gstin = v.toUpperCase().trim();
            const state = GST_STATES.find((s) => s.code === gstin.slice(0, 2));
            set({ gstin, ...(state ? { stateCode: state.code } : {}) });
          }}
        />
      )}
      <SelectField
        label="State"
        value={draft.stateCode ?? ""}
        onChange={(stateCode) => set({ stateCode })}
        options={[
          { value: "", label: "Choose a state" },
          ...GST_STATES.map((s) => ({ value: s.code, label: `${s.name} (${s.code})` })),
        ]}
      />
      <DateField
        label="Books begin on"
        value={draft.booksBeginOn}
        onChange={(booksBeginOn) => set({ booksBeginOn: booksBeginOn ?? draft.booksBeginOn })}
        today={today}
        disabled={initial !== undefined}
        hint={initial ? undefined : "This cannot be changed later"}
      />
      <CheckField
        label="Round invoice totals"
        value={draft.roundInvoiceTotals}
        onChange={(roundInvoiceTotals) => set({ roundInvoiceTotals })}
      />
      <CheckField
        label="Track party bills"
        value={draft.features.billWise}
        onChange={(billWise) => set({ features: { ...draft.features, billWise } })}
      />
      <TextField
        label="Invoice footer"
        value={draft.invoiceTerms ?? ""}
        onChange={(invoiceTerms) => set({ invoiceTerms })}
        maxLength={2000}
        lines={3}
        hint="Bank details and terms"
      />
      <div className="field">
        <label htmlFor="logo">Logo</label>
        <input
          id="logo"
          type="file"
          accept="image/png,image/jpeg"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const logo = await readPicture(file).catch(() => "");
            if (logo === "" || logo.length > MAX_LOGO_LENGTH)
              setProblems(["The logo must be a PNG or JPEG picture under 150 KB."]);
            else set({ logo });
          }}
        />
      </div>
      {draft.logo ? (
        <div className="actions">
          <img src={draft.logo} alt="Company logo" className="logo" />
          <ActionButton onClick={() => set({ logo: undefined })}>Remove logo</ActionButton>
        </div>
      ) : null}
      <Problems list={problems} />
      {saving.isSuccess && done ? <Notice kind="done">{done}</Notice> : null}
      <div className="actions">
        <ActionButton primary onClick={accept} disabled={saving.isPending}>
          Save <kbd>Ctrl+A</kbd>
        </ActionButton>
      </div>
    </EntryForm>
  );
}

export function CompanySettings() {
  const w = useWorkspace();
  const { id: _, ...settings } = w.masters.company;
  return (
    <Screen title="Company settings">
      <CompanyForm
        initial={settings}
        done="Saved."
        save={async (next) => {
          await w.api.update(next, w.companyVersion);
          await w.reload();
        }}
      />
    </Screen>
  );
}
