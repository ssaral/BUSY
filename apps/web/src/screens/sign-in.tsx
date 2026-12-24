/** Signing in, creating an account, accepting an invitation and changing a password. */
import type { Session } from "@distro/api";
import { ActionButton, Dialog, EntryForm, Notice, TextField } from "@distro/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useState } from "react";
import { explain } from "../messages.ts";
import { Loaded, Problems } from "../parts.tsx";
import { useClient } from "../workspace.tsx";

export function SignIn({
  onDone,
  email: known = "",
}: {
  readonly onDone: (session: Session) => void;
  readonly email?: string;
}) {
  const client = useClient();
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState(known);
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [organisation, setOrganisation] = useState("");
  const enter = useMutation({
    mutationFn: () =>
      creating
        ? client.signUp({ email, name, password, organisation })
        : client.signIn({ email, password }),
    onSuccess: onDone,
  });
  const again = known !== "";
  return (
    <div className="screen narrow">
      {again ? (
        <p>Your session ended. What you were typing is still here.</p>
      ) : (
        <h1>{creating ? "Create your organisation" : "Sign in to Distro"}</h1>
      )}
      <EntryForm
        key={String(creating)}
        label="Sign in"
        onAccept={() => enter.mutate()}
        busy={enter.isPending}
      >
        <TextField
          label="Email"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="username"
          disabled={again}
        />
        <TextField
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete={creating ? "new-password" : "current-password"}
          hint={creating ? "At least 10 characters" : undefined}
        />
        {creating ? (
          <>
            <TextField label="Your name" value={name} onChange={setName} autoComplete="name" />
            <TextField label="Organisation" value={organisation} onChange={setOrganisation} />
          </>
        ) : null}
        <Problems list={enter.error ? explain(enter.error) : []} />
        <div className="actions">
          <ActionButton primary onClick={() => enter.mutate()} disabled={enter.isPending}>
            {creating ? "Create" : "Sign in"}
          </ActionButton>
          {again ? null : (
            <ActionButton onClick={() => setCreating(!creating)}>
              {creating ? "I have an account" : "Create an account"}
            </ActionButton>
          )}
        </div>
      </EntryForm>
    </div>
  );
}

/** The invitation is in the part after #, which browsers never send to a server. */
export function AcceptInvite({ onDone }: { readonly onDone: (session: Session) => void }) {
  const client = useClient();
  const token = useLocation({ select: (l) => l.hash });
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const invite = useQuery({
    queryKey: ["invite", token],
    queryFn: () => client.findInvite(token),
    retry: false,
  });
  const accept = useMutation({
    mutationFn: () =>
      client.acceptInvite({ token, password, ...(invite.data?.registered ? {} : { name }) }),
    onSuccess: onDone,
  });
  return (
    <main className="screen narrow">
      <h1>Join an organisation</h1>
      {invite.error ? (
        <Notice kind="problem">
          This invitation has expired or was already used. Ask for a new one.
        </Notice>
      ) : (
        <Loaded query={invite}>
          {({ email, organisation, registered }) => (
            <EntryForm label="Join" onAccept={() => accept.mutate()} busy={accept.isPending}>
              <p>
                {organisation} invited {email}.
              </p>
              {registered ? null : (
                <TextField label="Your name" value={name} onChange={setName} autoComplete="name" />
              )}
              <TextField
                label="Password"
                type="password"
                value={password}
                onChange={setPassword}
                autoComplete={registered ? "current-password" : "new-password"}
                hint={registered ? "The one you already use" : "At least 10 characters"}
              />
              <Problems list={accept.error ? explain(accept.error) : []} />
              <ActionButton primary onClick={() => accept.mutate()} disabled={accept.isPending}>
                Join
              </ActionButton>
            </EntryForm>
          )}
        </Loaded>
      )}
    </main>
  );
}

export function ChangePassword({ onClose }: { readonly onClose: () => void }) {
  const client = useClient();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const change = useMutation({ mutationFn: () => client.changePassword({ current, next }) });
  return (
    <Dialog title="Change password" onClose={onClose}>
      {change.isSuccess ? (
        <Notice kind="done">Your password is changed.</Notice>
      ) : (
        <EntryForm label="Change password" onAccept={() => change.mutate()} busy={change.isPending}>
          <TextField
            label="Current password"
            type="password"
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
          />
          <TextField
            label="New password"
            type="password"
            value={next}
            onChange={setNext}
            autoComplete="new-password"
            hint="At least 10 characters"
          />
          <Problems list={change.error ? explain(change.error) : []} />
          <ActionButton primary onClick={() => change.mutate()} disabled={change.isPending}>
            Change
          </ActionButton>
        </EntryForm>
      )}
    </Dialog>
  );
}
