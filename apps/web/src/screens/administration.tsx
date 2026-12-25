/** People and devices, and moving data to and from Tally. */
import type { Role, TallyImportResult } from "@distro/api";
import { formatDate } from "@distro/core";
import { ActionButton, EntryForm, Notice, SelectField, TextField } from "@distro/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { explain, explainReason } from "../messages.ts";
import { download } from "../output.ts";
import { Loaded, Problems, Screen } from "../parts.tsx";
import { decodeTallyFile } from "../tally-file.ts";
import { ids, useWorkspace } from "../workspace.tsx";

const ROLES: { value: Role; label: string }[] = [
  { value: "owner", label: "Owner: everything" },
  { value: "accountant", label: "Accountant: everything except people" },
  { value: "operator", label: "Operator: daily entry, no cancelling" },
  { value: "salesperson", label: "Salesperson: own orders and receipts" },
  { value: "auditor", label: "Auditor: sees everything, changes nothing" },
];

export function People() {
  const { people, organisation, user } = useWorkspace();
  const queries = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("operator");
  const members = useQuery({
    queryKey: ["people", organisation.id],
    queryFn: () => people.members(),
  });
  const devices = useQuery({
    queryKey: ["devices", organisation.id],
    queryFn: () => people.devices(),
  });
  const invites = useQuery({
    queryKey: ["invites", organisation.id],
    queryFn: () => people.invites(),
  });
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: ["invites"] }),
      queries.invalidateQueries({ queryKey: ["people"] }),
      queries.invalidateQueries({ queryKey: ["devices"] }),
    ]);
  const invite = useMutation({
    mutationFn: () => people.invite({ email: email.trim(), role }),
    onSuccess: refresh,
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => people.withdrawInvite(id),
    onSuccess: refresh,
  });
  const change = useMutation({
    mutationFn: (v: { id: string; role: Role; active: boolean }) =>
      people.updateMember(v.id, { role: v.role, active: v.active }),
    onSuccess: refresh,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => people.revokeDevice(id),
    onSuccess: refresh,
  });
  const error = invite.error ?? withdraw.error ?? change.error ?? revoke.error;
  return (
    <Screen title="People and Devices">
      <Problems list={error ? explain(error) : []} />
      <Loaded query={members}>
        {(list) => (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Access</th>
              </tr>
            </thead>
            <tbody>
              {list.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td>{m.email}</td>
                  <td>
                    <SelectField<Role>
                      bare
                      label={`Role of ${m.name}`}
                      value={m.role}
                      disabled={m.id === user.id}
                      onChange={(next) => change.mutate({ id: m.id, role: next, active: m.active })}
                      options={ROLES}
                    />
                  </td>
                  <td>
                    {m.id === user.id ? (
                      "You"
                    ) : (
                      <ActionButton
                        onClick={() => change.mutate({ id: m.id, role: m.role, active: !m.active })}
                      >
                        {m.active ? "Switch off" : "Switch on"}
                      </ActionButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loaded>
      <h2>Invite someone</h2>
      <EntryForm
        label="Invite"
        onAccept={() => invite.mutate()}
        busy={invite.isPending}
        autoFocus={false}
      >
        <TextField label="Email" type="email" value={email} onChange={setEmail} />
        <SelectField<Role> label="Role" value={role} onChange={setRole} options={ROLES} />
        <ActionButton primary onClick={() => invite.mutate()} disabled={invite.isPending}>
          Make an invitation
        </ActionButton>
      </EntryForm>
      {invite.data ? (
        <Notice kind="done">
          Send this link to {email}. It works once, for {invite.data.days} days, and is not shown
          again:
          <p className="token">{`${window.location.origin}/invite#${invite.data.token}`}</p>
        </Notice>
      ) : null}
      {invites.data && invites.data.length > 0 ? (
        <table aria-label="Invitations not used yet">
          <thead>
            <tr>
              <th>Invited</th>
              <th>Role</th>
              <th>Invitation</th>
            </tr>
          </thead>
          <tbody>
            {invites.data.map((i) => (
              <tr key={i.id}>
                <td>{i.email}</td>
                <td>{ROLES.find((r) => r.value === i.role)?.label}</td>
                <td>
                  <ActionButton onClick={() => withdraw.mutate(i.id)}>Withdraw</ActionButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <h2>Devices</h2>
      <Loaded query={devices}>
        {(list) =>
          list.length === 0 ? (
            <p className="empty">No devices yet. Desktop and mobile apps will appear here.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Number prefix</th>
                  <th>Access</th>
                </tr>
              </thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.id}>
                    <td>{d.name}</td>
                    <td>{d.prefix}</td>
                    <td>
                      {d.revoked ? (
                        "Revoked"
                      ) : (
                        <ActionButton onClick={() => revoke.mutate(d.id)}>Revoke</ActionButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
      </Loaded>
    </Screen>
  );
}

function Issues({ result }: { readonly result: TallyImportResult }) {
  if (result.issues.length === 0) return null;
  return (
    <Notice kind="warning">
      {result.issues.length} things to look at:
      <ul>
        {result.issues.slice(0, 200).map((issue, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes order
          <li key={i}>{explainIssue(issue)}</li>
        ))}
      </ul>
    </Notice>
  );
}

const ISSUES: Readonly<Record<string, string>> = {
  OPTIONAL_VOUCHER_SKIPPED:
    "An optional voucher was left out, because it is not in Tally's books either",
};
const explainIssue = (issue: object): string => {
  const { code = "", ...details } = issue as { code?: string } & Record<string, unknown>;
  const words = Object.values(details).filter(
    (v) => typeof v === "string" || typeof v === "number",
  );
  const known = ISSUES[code] ?? explainReason({ code }).replace(/\.$/, "");
  return `${known === code ? code.toLowerCase().replaceAll("_", " ") : known}${words.length > 0 ? ` (${words.join(", ")})` : ""}`;
};

export function Tally() {
  const w = useWorkspace();
  const queries = useQueryClient();
  const [files, setFiles] = useState<readonly { name: string; text: string }[]>([]);
  const [key, setKey] = useState(ids.next);
  const send = (dryRun: boolean) =>
    w.api.importTally(
      files.map((f) => f.text),
      dryRun,
      dryRun ? ids.next() : key,
    );
  const check = useMutation({ mutationFn: () => send(true) });
  const bring = useMutation({
    mutationFn: () => send(false),
    onSuccess: async () => {
      setFiles([]);
      check.reset();
      await w.reload();
      await queries.invalidateQueries({ queryKey: ["figures"] });
    },
  });
  const exporting = useMutation({
    mutationFn: async (what: "masters" | "vouchers") => {
      const { xml } = await w.api.exportTally({ what, ...w.period });
      download(
        `Distro ${what} ${w.period.from} to ${w.period.to}.xml`,
        new Blob([xml], { type: "application/xml" }),
      );
    },
  });
  const error = check.error ?? bring.error ?? exporting.error;
  return (
    <Screen title="Tally Import and Export">
      <Problems list={error ? explain(error) : []} />
      <h2>Bring data in from Tally</h2>
      <p>
        In Tally, export "All Masters" and the "Day Book" as XML, then choose both files here.
        Things imported before are recognised and not added twice.
      </p>
      <div className="field">
        <label htmlFor="tally-files">XML files</label>
        <input
          id="tally-files"
          type="file"
          accept=".xml,text/xml,application/xml"
          multiple
          onChange={async (e) => {
            const chosen = [...(e.target.files ?? [])];
            check.reset();
            bring.reset();
            setKey(ids.next());
            setFiles(
              await Promise.all(
                chosen.map(async (f) => ({
                  name: f.name,
                  text: decodeTallyFile(new Uint8Array(await f.arrayBuffer())),
                })),
              ),
            );
          }}
        />
      </div>
      <div className="actions">
        <ActionButton
          onClick={() => check.mutate()}
          disabled={files.length === 0 || check.isPending}
        >
          {check.isPending ? "Checking…" : "Check the files"}
        </ActionButton>
        {check.data ? (
          <ActionButton primary onClick={() => bring.mutate()} disabled={bring.isPending}>
            {bring.isPending
              ? "Importing…"
              : `Import ${check.data.masters} masters and ${check.data.documents} vouchers`}
          </ActionButton>
        ) : null}
      </div>
      {check.data ? <Issues result={check.data} /> : null}
      {bring.data ? (
        <>
          <Notice kind="done">
            Imported {bring.data.masters} masters and {bring.data.documents} vouchers.{" "}
            {bring.data.skipped} were already here. Compare the trial balance with Tally's before
            you rely on it.
          </Notice>
          <Issues result={bring.data} />
        </>
      ) : null}
      <h2>Send data to Tally</h2>
      <p>
        Vouchers from {formatDate(w.period.from)} to {formatDate(w.period.to)}. In Tally, import the
        masters first. Try it on a copy of your Tally company first.
      </p>
      <div className="actions">
        <ActionButton onClick={() => exporting.mutate("masters")} disabled={exporting.isPending}>
          Download masters
        </ActionButton>
        <ActionButton onClick={() => exporting.mutate("vouchers")} disabled={exporting.isPending}>
          Download vouchers
        </ActionButton>
      </div>
    </Screen>
  );
}
