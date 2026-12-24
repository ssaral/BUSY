/** Creating and altering any master, from its list or from inside a voucher. */
import {
  type CompanyMasters,
  checkMasterChange,
  defaultGodown,
  GST_STATES,
  type ItemTaxRate,
  isUnder,
  type Ledger,
  type MasterChange,
  type MasterKind,
  type MasterTypes,
  mastersOfKind,
  type Quantity,
  type RegistrationType,
  type Taxability,
  type Unit,
  UQC_CODES,
} from "@distro/core";
import {
  ActionButton,
  CheckField,
  DateField,
  Dialog,
  EntryForm,
  Lookup,
  MoneyField,
  Notice,
  PercentField,
  QuantityField,
  RateField,
  SelectField,
  TextField,
  WholeField,
} from "@distro/ui";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { explain, explainReason } from "../messages.ts";
import { Problems } from "../parts.tsx";
import { ids, useWorkspace, type Workspace } from "../workspace.tsx";

export const MASTER_NAMES: Readonly<Record<MasterKind, string>> = {
  ledger: "Ledger",
  group: "Group",
  item: "Stock Item",
  unit: "Unit",
  stockGroup: "Stock Group",
  stockCategory: "Stock Category",
  godown: "Godown",
  batch: "Batch",
  priceLevel: "Price Level",
  price: "Price",
};

/** Fields of any master, before every one of them is filled in. */
type Draft<K extends MasterKind> = {
  readonly [F in keyof MasterTypes[K]]?: MasterTypes[K][F] | undefined;
} & { readonly id: string };
interface FormProps<K extends MasterKind> {
  readonly draft: Draft<K>;
  readonly set: (change: Omit<Partial<Draft<K>>, "id">) => void;
  readonly w: Workspace;
  readonly isNew: boolean;
}

const STATES = [
  { value: "", label: "Choose a state" },
  ...GST_STATES.map((s) => ({ value: s.code, label: `${s.name} (${s.code})` })),
];
const text = (value: string | undefined) => value ?? "";
/** An empty box means "not given". */
const given = (value: string) => (value === "" ? undefined : value);

function Name({
  draft,
  set,
}: {
  readonly draft: { name?: string | undefined; alias?: string | undefined };
  readonly set: (c: { name?: string; alias?: string | undefined }) => void;
}) {
  return (
    <>
      <TextField label="Name" value={text(draft.name)} onChange={(name) => set({ name })} />
      <TextField
        label="Alias"
        value={text(draft.alias)}
        onChange={(v) => set({ alias: given(v) })}
      />
    </>
  );
}

const optionsOf = (records: ReadonlyMap<string, { id: string; name: string }>, except?: string) =>
  [...records.values()].filter((r) => r.id !== except).map((r) => ({ id: r.id, label: r.name }));

function LedgerForm({ draft, set, w }: FormProps<"ledger">) {
  const { tree } = w.masters;
  const isParty =
    draft.groupId !== undefined && isUnder(tree, draft.groupId, "sundryDebtors", "sundryCreditors");
  const isTax = draft.groupId !== undefined && isUnder(tree, draft.groupId, "dutiesTaxes");
  const { party, opening, purpose } = draft;
  const home = w.masters.company.stateCode;
  const setParty = (change: Partial<NonNullable<Ledger["party"]>>) => {
    const next = { registrationType: "regular" as const, stateCode: home, ...party, ...change };
    // Clearing a box removes the field instead of storing an empty one.
    set({
      party: Object.fromEntries(
        Object.entries(next).filter(([, v]) => v !== ""),
      ) as unknown as NonNullable<Ledger["party"]>,
    });
  };
  const chooseGroup = (groupId: string | undefined) => {
    const nowParty =
      groupId !== undefined && isUnder(tree, groupId, "sundryDebtors", "sundryCreditors");
    set({
      groupId,
      billWise: nowParty && w.masters.company.features.billWise,
      party: nowParty ? (party ?? { registrationType: "regular", stateCode: home }) : undefined,
      purpose: undefined,
    });
  };
  return (
    <>
      <Name draft={draft} set={set} />
      <Lookup
        label="Under"
        options={w.choices.groups}
        value={draft.groupId}
        onChange={chooseGroup}
      />
      {isParty ? (
        <>
          <SelectField<RegistrationType>
            label="GST registration"
            value={party?.registrationType ?? "regular"}
            onChange={(registrationType) => setParty({ registrationType })}
            options={[
              { value: "regular", label: "Regular" },
              { value: "composition", label: "Composition" },
              { value: "unregistered", label: "Unregistered" },
              { value: "consumer", label: "Consumer" },
              { value: "sez", label: "SEZ" },
            ]}
          />
          <TextField
            label="GSTIN"
            value={text(party?.gstin)}
            maxLength={15}
            onChange={(v) => {
              const gstin = v.toUpperCase().trim();
              // The first two digits are the state, so it need not be entered twice.
              const known = GST_STATES.some((s) => s.code === gstin.slice(0, 2));
              setParty({ gstin, ...(known ? { stateCode: gstin.slice(0, 2) } : {}) });
            }}
          />
          <SelectField
            label="State"
            value={party?.stateCode ?? home}
            onChange={(stateCode) => setParty({ stateCode })}
            options={STATES}
          />
          <TextField
            label="Address"
            value={text(party?.address)}
            onChange={(address) => setParty({ address })}
            maxLength={1000}
            lines={2}
          />
          <TextField
            label="PIN code"
            value={text(party?.pincode)}
            onChange={(pincode) => setParty({ pincode })}
            maxLength={10}
          />
          <TextField
            label="Phone"
            value={text(party?.phone)}
            onChange={(phone) => setParty({ phone })}
            maxLength={50}
          />
          <TextField
            label="Email"
            value={text(party?.email)}
            onChange={(email) => setParty({ email })}
          />
          <CheckField
            label="Track bill by bill"
            value={draft.billWise ?? false}
            onChange={(billWise) => set({ billWise })}
          />
          <WholeField
            label="Credit days"
            value={draft.creditDays}
            onChange={(creditDays) => set({ creditDays })}
          />
          <MoneyField
            label="Credit limit"
            value={draft.creditLimit}
            onChange={(creditLimit) => set({ creditLimit })}
          />
          {w.masters.priceLevels.size > 0 ? (
            <Lookup
              label="Price level"
              options={optionsOf(w.masters.priceLevels)}
              value={draft.priceLevelId}
              onChange={(priceLevelId) => set({ priceLevelId })}
            />
          ) : null}
        </>
      ) : null}
      {isTax ? (
        <SelectField
          label="Tax"
          value={purpose?.kind === "tax" ? `${purpose.component} ${purpose.direction}` : ""}
          onChange={(v) => {
            const [component, direction] = v.split(" ");
            set({
              purpose:
                v === ""
                  ? undefined
                  : ({ kind: "tax", component, direction } as NonNullable<Ledger["purpose"]>),
            });
          }}
          options={[
            { value: "", label: "Not a GST ledger" },
            ...["CGST", "SGST", "IGST", "CESS"].flatMap((c) =>
              ["output", "input"].map((d) => ({ value: `${c} ${d}`, label: `${c}, ${d}` })),
            ),
          ]}
        />
      ) : null}
      <MoneyField
        label="Opening balance"
        value={opening?.amount}
        onChange={(amount) =>
          set({
            opening: amount === undefined ? undefined : { side: opening?.side ?? "Dr", amount },
          })
        }
      />
      {opening ? (
        <SelectField
          label="Opening side"
          value={opening.side}
          onChange={(side) => set({ opening: { ...opening, side } })}
          options={[
            { value: "Dr", label: "Debit" },
            { value: "Cr", label: "Credit" },
          ]}
        />
      ) : null}
    </>
  );
}

function GroupForm({ draft, set, w }: FormProps<"group">) {
  const parent = w.masters.tree.byId.get(draft.parentId ?? "");
  return (
    <>
      <Name draft={draft} set={set} />
      <Lookup
        label="Under"
        options={w.choices.groups.filter((g) => g.id !== draft.id)}
        value={draft.parentId ?? undefined}
        disabled={draft.predefined !== undefined}
        onChange={(id) => {
          const chosen = w.masters.tree.byId.get(id ?? "");
          set({
            parentId: id ?? null,
            ...(chosen
              ? { nature: chosen.nature, affectsGrossProfit: chosen.affectsGrossProfit }
              : {}),
          });
        }}
      />
      {parent ? null : (
        <SelectField
          label="Nature"
          value={draft.nature ?? "Assets"}
          disabled={draft.predefined !== undefined}
          onChange={(nature) => set({ nature })}
          options={(["Assets", "Liabilities", "Income", "Expenses"] as const).map((value) => ({
            value,
            label: value,
          }))}
        />
      )}
    </>
  );
}

const TAXABILITY: { value: Taxability; label: string }[] = [
  { value: "taxable", label: "Taxable" },
  { value: "nilRated", label: "Nil rated" },
  { value: "exempt", label: "Exempt" },
  { value: "nonGst", label: "Non-GST" },
];

function ItemForm({ draft, set, w }: FormProps<"item">) {
  const { masters } = w;
  const rates = draft.taxRates ?? [];
  const latest = rates.at(-1);
  const setRate = (change: Partial<ItemTaxRate>) =>
    set({
      taxRates: [
        ...rates.slice(0, -1),
        {
          from: masters.company.booksBeginOn,
          taxability: "taxable",
          rateBp: 0,
          ...latest,
          ...change,
        },
      ],
    });
  const godownId = defaultGodown(masters.godowns)?.id ?? "";
  const { opening = [], alternateUnit } = draft;
  const [stock] = opening;
  const units = [...masters.units.values()]
    .filter((u) => u.kind === "simple")
    .map((u) => ({ id: u.id, label: u.name }));
  return (
    <>
      <Name draft={draft} set={set} />
      <TextField
        label="Part number"
        value={text(draft.partNumber)}
        onChange={(v) => set({ partNumber: given(v) })}
        maxLength={100}
      />
      {masters.stockGroups.size > 0 ? (
        <Lookup
          label="Stock group"
          options={optionsOf(masters.stockGroups)}
          value={draft.stockGroupId}
          onChange={(stockGroupId) => set({ stockGroupId })}
        />
      ) : null}
      {masters.stockCategories.size > 0 ? (
        <Lookup
          label="Category"
          options={optionsOf(masters.stockCategories)}
          value={draft.stockCategoryId}
          onChange={(stockCategoryId) => set({ stockCategoryId })}
        />
      ) : null}
      <Lookup
        label="Unit"
        options={units}
        value={draft.baseUnitId}
        onChange={(baseUnitId) => set({ baseUnitId })}
      />
      <Lookup
        label="Second unit"
        options={units.filter((u) => u.id !== draft.baseUnitId)}
        value={alternateUnit?.unitId}
        onChange={(unitId) =>
          set({
            alternateUnit:
              unitId === undefined
                ? undefined
                : { alternate: 1000 as Quantity, base: 1000 as Quantity, ...alternateUnit, unitId },
          })
        }
      />
      {alternateUnit ? (
        <QuantityField
          label="One second unit is"
          hint={`${masters.units.get(draft.baseUnitId ?? "")?.name ?? "units"} in one ${masters.units.get(alternateUnit.unitId)?.name ?? ""}`}
          value={alternateUnit.base}
          onChange={(base) =>
            set({
              alternateUnit: {
                ...alternateUnit,
                alternate: 1000 as Quantity,
                base: base ?? (0 as Quantity),
              },
            })
          }
        />
      ) : null}
      <TextField
        label="HSN"
        value={text(draft.hsn)}
        onChange={(v) => set({ hsn: given(v.trim()) })}
        maxLength={8}
      />
      <SelectField
        label="GST"
        value={latest?.taxability ?? "taxable"}
        onChange={(taxability) =>
          setRate({ taxability, ...(taxability === "taxable" ? {} : { rateBp: 0 }) })
        }
        options={TAXABILITY}
      />
      {(latest?.taxability ?? "taxable") === "taxable" ? (
        <PercentField
          label="GST rate %"
          value={latest?.rateBp}
          onChange={(rateBp) => setRate({ rateBp: rateBp ?? 0 })}
        />
      ) : null}
      <DateField
        label="Rate applies from"
        value={latest?.from}
        today={w.today}
        onChange={(from) => (from ? setRate({ from }) : undefined)}
      />
      {rates.length > 1 ? <p className="hint">Earlier rates are kept for older vouchers.</p> : null}
      {latest ? (
        <ActionButton
          onClick={() => set({ taxRates: [...rates, { ...latest, from: w.today }] })}
          disabled={latest.from === w.today}
        >
          Add a new rate from today
        </ActionButton>
      ) : null}
      <RateField
        label="Selling price"
        value={draft.standardPrice}
        onChange={(standardPrice) => set({ standardPrice })}
      />
      <RateField
        label="Usual cost"
        value={draft.standardCost}
        onChange={(standardCost) => set({ standardCost })}
      />
      <MoneyField label="MRP" value={draft.mrp} onChange={(mrp) => set({ mrp })} />
      <QuantityField
        label="Reorder level"
        value={draft.reorderLevel}
        onChange={(reorderLevel) => set({ reorderLevel })}
      />
      <QuantityField
        label="Reorder quantity"
        value={draft.reorderQuantity}
        onChange={(reorderQuantity) => set({ reorderQuantity })}
      />
      <CheckField
        label="Uses batches"
        value={draft.tracksBatches ?? false}
        onChange={(tracksBatches) =>
          set({ tracksBatches, ...(tracksBatches ? {} : { tracksExpiry: false }) })
        }
      />
      {draft.tracksBatches ? (
        <CheckField
          label="Has expiry dates"
          value={draft.tracksExpiry ?? false}
          onChange={(tracksExpiry) => set({ tracksExpiry })}
        />
      ) : null}
      <SelectField
        label="Valuation"
        value={draft.valuation ?? "average"}
        onChange={(valuation) => set({ valuation })}
        options={[
          { value: "average", label: "Average cost" },
          { value: "fifo", label: "First in, first out" },
        ]}
      />
      {draft.tracksBatches || opening.length > 1 ? null : (
        <>
          <QuantityField
            label="Opening stock"
            value={stock?.quantity}
            onChange={(quantity) =>
              set({
                opening:
                  quantity === undefined
                    ? undefined
                    : [{ value: 0 as never, godownId, ...stock, quantity }],
              })
            }
          />
          {stock ? (
            <MoneyField
              label="Opening value"
              value={stock.value}
              onChange={(value) => set({ opening: [{ ...stock, value: value ?? (0 as never) }] })}
            />
          ) : null}
        </>
      )}
    </>
  );
}

function UnitForm({
  draft,
  set,
}: {
  readonly draft: Partial<Extract<Unit, { kind: "simple" }>>;
  readonly set: (change: object) => void;
}) {
  return (
    <>
      <TextField
        label="Name"
        value={text(draft.name)}
        onChange={(name) => set({ name })}
        maxLength={20}
        hint="Such as Pcs or Box"
      />
      <TextField
        label="Full name"
        value={text(draft.formalName)}
        onChange={(v) => set({ formalName: given(v) })}
      />
      <SelectField
        label="GST unit code"
        value={draft.uqc ?? "PCS"}
        onChange={(uqc) => set({ uqc })}
        options={[...UQC_CODES].sort().map((c) => ({ value: c, label: c }))}
      />
      <WholeField
        label="Decimals"
        value={draft.decimals ?? 0}
        onChange={(decimals) => set({ decimals: decimals ?? 0 })}
      />
    </>
  );
}

function TreeForm({
  draft,
  set,
  records,
}: FormProps<"stockGroup"> & {
  readonly records: ReadonlyMap<string, { id: string; name: string }>;
}) {
  return (
    <>
      <Name draft={draft} set={set} />
      <Lookup
        label="Under"
        options={optionsOf(records, draft.id)}
        value={draft.parentId ?? undefined}
        onChange={(id) => set({ parentId: id ?? null })}
      />
    </>
  );
}

function GodownForm({ draft, set, w }: FormProps<"godown">) {
  return (
    <>
      <TreeForm draft={draft} set={set} w={w} isNew records={w.masters.godowns} />
      <TextField
        label="Address"
        value={text(draft.address)}
        onChange={(v) => set({ address: given(v) })}
        maxLength={1000}
        lines={2}
      />
      <CheckField
        label="Main godown"
        value={draft.isDefault ?? false}
        onChange={(isDefault) => set({ isDefault })}
      />
      <CheckField
        label="Holds others' stock"
        value={draft.thirdParty ?? false}
        onChange={(thirdParty) => set({ thirdParty })}
      />
    </>
  );
}

function BatchForm({ draft, set, w, isNew }: FormProps<"batch">) {
  const items = w.choices.items.filter((i) => w.masters.items.get(i.id)?.tracksBatches);
  return (
    <>
      <Lookup
        label="Item"
        options={items}
        value={draft.itemId}
        onChange={(itemId) => set({ itemId })}
        disabled={!isNew}
      />
      <TextField
        label="Batch number"
        value={text(draft.number)}
        onChange={(number) => set({ number })}
        maxLength={60}
      />
      <DateField
        label="Manufactured on"
        value={draft.manufacturedOn}
        onChange={(manufacturedOn) => set({ manufacturedOn })}
        today={w.today}
      />
      <DateField
        label="Expires on"
        value={draft.expiresOn}
        onChange={(expiresOn) => set({ expiresOn })}
        today={w.today}
      />
    </>
  );
}

function PriceForm({ draft, set, w }: FormProps<"price">) {
  return (
    <>
      <Lookup
        label="Price level"
        options={optionsOf(w.masters.priceLevels)}
        value={draft.priceLevelId}
        onChange={(priceLevelId) => set({ priceLevelId })}
      />
      <Lookup
        label="Item"
        options={w.choices.items}
        value={draft.itemId}
        onChange={(itemId) => set({ itemId })}
      />
      <DateField
        label="From"
        value={draft.from}
        onChange={(from) => set({ from })}
        today={w.today}
      />
      <QuantityField
        label="From quantity"
        value={draft.minQuantity}
        onChange={(minQuantity) => set({ minQuantity })}
        hint="Leave empty for any quantity"
      />
      <RateField label="Rate" value={draft.rate} onChange={(rate) => set({ rate })} />
      <PercentField
        label="Discount %"
        value={draft.discountBp}
        onChange={(discountBp) => set({ discountBp })}
      />
    </>
  );
}

/** A new master with the usual answers already given. */
function blank(
  kind: MasterKind,
  name: string,
  w: Workspace,
  preset: object,
): Record<string, unknown> {
  const { masters, today } = w;
  const common = { id: ids.next(), name };
  const simple = [...masters.units.values()].filter((u) => u.kind === "simple");
  const starts: Record<MasterKind, object> = {
    ledger: { billWise: false },
    group: { parentId: null, nature: "Assets", affectsGrossProfit: false },
    item: {
      baseUnitId: (simple.find((u) => u.uqc === "PCS") ?? simple[0])?.id,
      taxRates: [
        {
          from: masters.company.booksBeginOn,
          taxability: "taxable",
          rateBp: 1800,
        } satisfies ItemTaxRate,
      ],
      tracksBatches: false,
      tracksExpiry: false,
      valuation: "average",
    },
    unit: { kind: "simple", decimals: 0, uqc: "PCS" },
    stockGroup: { parentId: null },
    stockCategory: { parentId: null },
    godown: { parentId: null, isDefault: false, thirdParty: false },
    batch: { number: name, name: undefined },
    priceLevel: {},
    price: { name: undefined, from: today },
  };
  return { ...common, ...starts[kind], ...preset };
}

/** Problems to fix before asking the engine, because it expects complete records. */
function incomplete(kind: MasterKind, draft: Record<string, unknown>): string[] {
  const needed: Partial<Record<MasterKind, [field: string, message: string][]>> = {
    ledger: [["groupId", "Choose what this ledger is under."]],
    item: [["baseUnitId", "Choose a unit."]],
    batch: [["itemId", "Choose an item."]],
    price: [
      ["priceLevelId", "Choose a price level."],
      ["itemId", "Choose an item."],
      ["from", "Enter the date it applies from."],
      ["rate", "Enter the rate."],
    ],
  };
  return (needed[kind] ?? [])
    .filter(([field]) => draft[field] === undefined)
    .map(([, message]) => message);
}

export interface MasterRequest {
  readonly kind: MasterKind;
  /** Leave out to create. */
  readonly id?: string;
  readonly name?: string;
  readonly preset?: object;
  readonly onSaved?: (id: string) => void;
}

const checkWith = (change: MasterChange, masters: CompanyMasters) =>
  checkMasterChange(change, masters).map(explainReason);

export function MasterDialog({
  request,
  onClose,
}: {
  readonly request: MasterRequest;
  readonly onClose: () => void;
}) {
  const w = useWorkspace();
  const { kind, id, name = "", preset = {}, onSaved } = request;
  const [draft, setDraft] = useState(() => {
    const existing = id === undefined ? undefined : mastersOfKind(w.masters, kind).get(id);
    return (
      (existing as unknown as Record<string, unknown> | undefined) ?? blank(kind, name, w, preset)
    );
  });
  const version = useRef(id === undefined ? undefined : w.masters.versions.get(id));
  const key = useRef(ids.next());
  const [problems, setProblems] = useState<readonly string[]>([]);
  const isNew = version.current === undefined;
  const saving = useMutation({
    mutationFn: (change: MasterChange) => w.api.saveMaster(change, version.current, key.current),
    onSuccess: async (saved) => {
      await w.reload();
      onSaved?.(saved.id);
      onClose();
    },
    onError: (error) => {
      key.current = ids.next();
      setProblems(explain(error));
    },
  });
  const accept = () => {
    const data = Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== undefined));
    const change = { kind, data } as unknown as MasterChange;
    const missing = incomplete(kind, draft);
    const found = missing.length > 0 ? missing : checkWith(change, w.masters);
    setProblems(found);
    if (found.length === 0) saving.mutate(change);
  };
  const set = (change: object) => setDraft((d) => ({ ...d, ...change }));
  // Each form knows its own fields; the draft is one open record underneath.
  const props = { draft: draft as never, set, w, isNew };
  const forms: Record<MasterKind, () => React.ReactNode> = {
    ledger: () => <LedgerForm {...props} />,
    group: () => <GroupForm {...props} />,
    item: () => <ItemForm {...props} />,
    unit: () =>
      draft.kind === "simple" ? (
        <UnitForm {...props} />
      ) : (
        <Notice kind="warning">Compound units came from Tally and cannot be changed here.</Notice>
      ),
    stockGroup: () => <TreeForm {...props} records={w.masters.stockGroups} />,
    stockCategory: () => <TreeForm {...props} records={w.masters.stockCategories} />,
    godown: () => <GodownForm {...props} />,
    batch: () => <BatchForm {...props} />,
    priceLevel: () => <Name {...props} />,
    price: () => <PriceForm {...props} />,
  };
  return (
    <Dialog title={`${isNew ? "Create" : "Alter"} ${MASTER_NAMES[kind]}`} onClose={onClose}>
      <EntryForm label={MASTER_NAMES[kind]} onAccept={accept} busy={saving.isPending}>
        {forms[kind]()}
        <Problems list={problems} />
        <div className="actions">
          <ActionButton primary onClick={accept} disabled={saving.isPending}>
            Save <kbd>Ctrl+A</kbd>
          </ActionButton>
          <ActionButton onClick={onClose}>
            Close <kbd>Esc</kbd>
          </ActionButton>
        </div>
      </EntryForm>
    </Dialog>
  );
}
