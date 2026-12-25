/** Reports, the day book, master lists and the audit trail. */
import type { DocumentSummary, DocumentType, ReportRequest } from "@distro/api";
import { groupPath, type MasterKind, mastersOfKind } from "@distro/core";
import { ActionButton, Lookup, Notice, SelectField, TextField } from "@distro/ui";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useDeferredValue, useMemo, useState } from "react";
import { DOCUMENTS } from "../documents.ts";
import { MASTER_NAMES, MasterDialog, type MasterRequest } from "../masters/master-dialog.tsx";
import { downloadExcel, downloadPdf } from "../output.ts";
import { Loaded, Problems, Screen, useGo } from "../parts.tsx";
import { REPORTS, type ReportKey, type ReportKind, reportTable } from "../report-tables.ts";
import { DataTable, type Row, type Table } from "../table.tsx";
import { nameOf, useWorkspace } from "../workspace.tsx";

function ExportButtons({ table }: { readonly table: Table }) {
  const { masters } = useWorkspace();
  const [failed, setFailed] = useState(false);
  const run = (work: (table: Table, company: string) => Promise<void>) => () => {
    setFailed(false);
    work(table, masters.company.tradeName ?? masters.company.legalName).catch(() =>
      setFailed(true),
    );
  };
  return (
    <>
      <ActionButton keys="Alt+E" onClick={run(downloadExcel)}>
        Excel
      </ActionButton>
      <ActionButton keys="Alt+P" onClick={run(downloadPdf)}>
        PDF
      </ActionButton>
      {failed ? <Problems list={["The file could not be made."]} /> : null}
    </>
  );
}

export function ReportScreen({
  name,
  ledger,
  item,
}: {
  readonly name: ReportKey;
  readonly ledger?: string | undefined;
  readonly item?: string | undefined;
}) {
  const w = useWorkspace();
  const go = useGo();
  const kind: ReportKind = REPORTS[name];
  const subject = kind.needs === "ledger" ? ledger : kind.needs === "item" ? item : undefined;
  const ready = kind.needs === undefined || subject !== undefined;
  const { period, today } = w;
  const request = useMemo(
    (): ReportRequest => ({
      ...period,
      ...(kind.countsDays && period.from <= today && today < period.to ? { to: today } : {}),
      ...kind.request,
      ...(kind.needs === "ledger" && ledger ? { ledgerId: ledger } : {}),
      ...(kind.needs === "item" && item ? { itemId: item } : {}),
    }),
    [period, today, kind, ledger, item],
  );
  const query = useQuery({
    queryKey: ["figures", "report", kind.report, request],
    enabled: ready,
    queryFn: () => w.api.report(kind.report, request),
  });
  const { data } = query;
  const table = useMemo(
    () => (data === undefined ? undefined : reportTable(name, data, w.masters, request)),
    [data, name, w.masters, request],
  );
  if (!w.may.reports.includes(kind.report))
    return (
      <Screen title={kind.name}>
        <Notice kind="problem">Your role does not allow this.</Notice>
      </Screen>
    );
  return (
    <Screen
      title={table?.title ?? kind.name}
      actions={table ? <ExportButtons table={table} /> : undefined}
    >
      {kind.needs ? (
        <Lookup
          key={subject ?? ""}
          label={kind.needs === "ledger" ? "Ledger" : "Item"}
          options={kind.needs === "ledger" ? w.choices.ledgers : w.choices.items}
          value={subject}
          onChange={(id) =>
            id ? go.to(`/report/${name}`, { [kind.needs ?? "ledger"]: id }) : undefined
          }
        />
      ) : null}
      {ready ? (
        <Loaded query={{ data: table, error: query.error, isPending: query.isPending }}>
          {(t) => <DataTable key={t.title} table={t} onOpen={go.open} />}
        </Loaded>
      ) : null}
    </Screen>
  );
}

const PAGE = 500;

export function DayBook({
  item,
  ledger,
}: {
  readonly item?: string | undefined;
  readonly ledger?: string | undefined;
}) {
  const w = useWorkspace();
  const go = useGo();
  const [type, setType] = useState<DocumentType | "">("");
  const [typed, setTyped] = useState("");
  // Typing stays quick: the list catches up when the user pauses.
  const search = useDeferredValue(typed.trim());
  const filter = {
    ...w.period,
    ...(type === "" ? {} : { types: [type] }),
    ...(search === "" ? {} : { search }),
    ...(item === undefined ? {} : { itemId: item }),
    ...(ledger === undefined ? {} : { ledgerId: ledger }),
  };
  const query = useInfiniteQuery({
    queryKey: ["figures", "documents", filter],
    queryFn: ({ pageParam }) =>
      w.api.documents({ ...filter, limit: PAGE, ...(pageParam ? { after: pageParam } : {}) }),
    initialPageParam: undefined as { date: DocumentSummary["date"]; id: string } | undefined,
    getNextPageParam: (page) => {
      const last = page.at(-1);
      return page.length === PAGE && last ? { date: last.date, id: last.id } : undefined;
    },
    placeholderData: keepPreviousData,
  });
  const about = item
    ? `: ${nameOf(w.masters.items, item)}`
    : ledger
      ? `: ${nameOf(w.masters.ledgers, ledger)}`
      : "";
  const table = useMemo((): Table | undefined => {
    if (!query.data) return undefined;
    return {
      title: `Day Book${about}`,
      columns: [
        { title: "Date", kind: "date" },
        { title: "Particulars", kind: "text" },
        { title: "Voucher", kind: "text" },
        { title: "Number", kind: "text" },
        { title: "Status", kind: "text" },
        { title: "Amount", kind: "amount" },
      ],
      rows: query.data.pages.flat().map(
        (d): Row => ({
          key: d.id,
          cells: [
            d.date,
            nameOf(w.masters.ledgers, d.partyLedgerId),
            DOCUMENTS[d.type].name,
            d.number,
            d.status === "cancelled" ? "Cancelled" : "",
            d.total,
          ],
          target: { document: d.id },
        }),
      ),
    };
  }, [query.data, about, w.masters]);
  return (
    <Screen
      title={`Day Book${about}`}
      actions={table ? <ExportButtons table={table} /> : undefined}
    >
      <div className="columns">
        <SelectField<DocumentType | "">
          label="Voucher"
          value={type}
          onChange={setType}
          options={[
            { value: "", label: "All" },
            ...w.may.view.map((t) => ({ value: t, label: DOCUMENTS[t].name })),
          ]}
        />
        <TextField
          label="Find"
          value={typed}
          onChange={setTyped}
          hint="Number, reference or narration"
        />
      </div>
      <Loaded query={{ data: table, error: query.error, isPending: query.isPending }}>
        {(t) => (
          <DataTable
            table={t}
            onOpen={go.open}
            onEnd={query.hasNextPage && !query.isFetching ? () => query.fetchNextPage() : undefined}
            empty="No vouchers in this period"
          />
        )}
      </Loaded>
      {query.hasNextPage ? (
        <p className="hint">
          More vouchers load as you scroll. Excel and PDF hold only those loaded so far.
        </p>
      ) : null}
    </Screen>
  );
}

export function MasterList({
  kind,
  open,
}: {
  readonly kind: MasterKind;
  readonly open?: string | undefined;
}) {
  const w = useWorkspace();
  const { masters } = w;
  const mayEdit = w.may.editMasters.includes(kind);
  const [request, setRequest] = useState<MasterRequest | undefined>(
    open === undefined ? undefined : { kind, id: open },
  );
  const [find, setFind] = useState("");
  const table = useMemo((): Table => {
    const about = (id: string): string => {
      switch (kind) {
        case "ledger":
          return nameOf(masters.tree.byId, masters.ledgers.get(id)?.groupId);
        case "group":
          return groupPath(masters.tree, id)
            .slice(1)
            .map((g) => g.name)
            .join(" / ");
        case "item":
          return nameOf(masters.units, masters.items.get(id)?.baseUnitId);
        case "batch":
          return nameOf(masters.items, masters.batches.get(id)?.itemId);
        case "price":
          return nameOf(masters.priceLevels, masters.prices.get(id)?.priceLevelId);
        case "godown":
          return masters.godowns.get(id)?.isDefault ? "Main godown" : "";
        default:
          return "";
      }
    };
    const label = (record: { id: string }): string => {
      if ("name" in record) return String(record.name);
      if ("number" in record) return String(record.number);
      return nameOf(masters.items, masters.prices.get(record.id)?.itemId);
    };
    const wanted = find.trim().toLowerCase();
    const rows = [...mastersOfKind(masters, kind).values()]
      .map((r) => ({
        key: r.id,
        cells: [label(r), "alias" in r ? r.alias : "", about(r.id)],
        target: { master: { kind, id: r.id } },
      }))
      .filter((r) => wanted === "" || r.cells.some((c) => c?.toLowerCase().includes(wanted)))
      .sort((a, b) => (a.cells[0] ?? "").localeCompare(b.cells[0] ?? "", "en-IN"));
    return {
      title: MASTER_NAMES[kind],
      columns: [
        { title: "Name", kind: "text" },
        { title: "Alias", kind: "text" },
        { title: "Details", kind: "text" },
      ],
      rows,
    };
  }, [masters, kind, find]);
  return (
    <Screen
      title={`${MASTER_NAMES[kind]} list`}
      actions={
        <>
          {mayEdit ? (
            <ActionButton primary keys="Alt+C" onClick={() => setRequest({ kind })}>
              Create
            </ActionButton>
          ) : null}
          <ExportButtons table={table} />
        </>
      }
    >
      <TextField label="Find" value={find} onChange={setFind} />
      <DataTable
        table={table}
        onOpen={(t) =>
          "master" in t && mayEdit ? setRequest({ kind, id: t.master.id }) : undefined
        }
        empty="None yet"
      />
      {request && mayEdit ? (
        <MasterDialog
          key={request.id ?? "new"}
          request={request}
          onClose={() => setRequest(undefined)}
        />
      ) : null}
    </Screen>
  );
}

const ACTIONS = { create: "Created", alter: "Altered", cancel: "Cancelled" } as const;

const PEOPLE_NAMES: Readonly<Record<string, string>> = {
  member: "Person",
  invite: "Invitation",
  device: "Device",
};

export function AuditTrail() {
  const w = useWorkspace();
  const [about, setAbout] = useState<"company" | "people">("company");
  const query = useInfiniteQuery({
    queryKey: ["figures", "audit", about],
    queryFn: ({ pageParam }) =>
      (about === "company" ? w.api : w.people).audit(
        pageParam === undefined ? {} : { before: pageParam },
      ),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => (page.length === 0 ? undefined : page.at(-1)?.position),
  });
  const people = useQuery({
    queryKey: ["people", w.organisation.id],
    enabled: w.may.managePeople,
    queryFn: () => w.people.members(),
  });
  const go = useGo();
  const table = useMemo((): Table | undefined => {
    if (!query.data) return undefined;
    const nameOfUser = (id: string) =>
      people.data?.find((p) => p.id === id)?.name ?? (id === w.user.id ? w.user.name : id);
    const labelOf = (value: unknown): string => {
      const v = (value ?? {}) as Record<
        "name" | "number" | "legalName" | "email" | "role" | "id",
        string | undefined
      > & { active?: boolean };
      if (v.role !== undefined)
        return `${v.email ?? nameOfUser(v.id ?? "")}: ${v.role}${v.active === false ? ", switched off" : ""}`;
      return v.number ?? v.name ?? v.legalName ?? "";
    };
    return {
      title: "Audit Trail",
      columns: ["When", "Who", "What", "Kind", "Name or number"].map((title) => ({
        title,
        kind: "text" as const,
      })),
      rows: query.data.pages.flat().map((a): Row => {
        const known =
          a.entity in DOCUMENTS
            ? DOCUMENTS[a.entity as DocumentType].name
            : (MASTER_NAMES[a.entity as MasterKind] ?? PEOPLE_NAMES[a.entity] ?? a.entity);
        return {
          key: String(a.position),
          cells: [
            new Date(a.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
            nameOfUser(a.userId),
            ACTIONS[a.action],
            known,
            labelOf(a.after),
          ],
          ...(a.entity in DOCUMENTS ? { target: { document: a.entityId } } : {}),
        };
      }),
    };
  }, [query.data, people.data, w.user]);
  return (
    <Screen title="Audit Trail" actions={table ? <ExportButtons table={table} /> : undefined}>
      <p className="hint">
        Every change is recorded and nothing here can be edited or switched off.
      </p>
      <SelectField
        label="Changes to"
        value={about}
        onChange={setAbout}
        options={[
          { value: "company", label: "This company's records" },
          { value: "people", label: "People, invitations and devices" },
        ]}
      />
      <Loaded query={{ data: table, error: query.error, isPending: query.isPending }}>
        {(t) => (
          <DataTable
            table={t}
            onOpen={go.open}
            onEnd={query.hasNextPage && !query.isFetching ? () => query.fetchNextPage() : undefined}
          />
        )}
      </Loaded>
    </Screen>
  );
}
