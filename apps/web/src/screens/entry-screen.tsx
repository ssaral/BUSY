/** Creating a document, or altering one. */
import type { AnyDocument, DocumentType, PostingResult } from "@distro/api";
import { ActionButton, Notice, TextField, useShortcuts } from "@distro/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { DOCUMENTS } from "../documents.ts";
import { type ItemDocumentType, itemDraftFrom } from "../entry/item-draft.ts";
import { ItemEntry } from "../entry/item-entry.tsx";
import { moneyDraftFrom } from "../entry/money-draft.ts";
import { MoneyEntry } from "../entry/money-entry.tsx";
import { StockEntry, stockDraftFrom } from "../entry/stock-entry.tsx";
import { type Altering, savedMessage } from "../entry/use-saving.tsx";
import { Loaded, Screen, useGo } from "../parts.tsx";
import { useWorkspace } from "../workspace.tsx";

function Form(props: {
  readonly type: DocumentType;
  readonly document?: AnyDocument;
  readonly altering?: Altering;
  readonly onSaved: (result: PostingResult) => void;
}) {
  const { type, document, altering, onSaved } = props;
  const w = useWorkspace();
  const common = { altering, onSaved };
  // A sale or purchase that came from Tally without items is altered as a plain voucher.
  const items =
    document && DOCUMENTS[type].form === "items"
      ? itemDraftFrom(document, type as ItemDocumentType)
      : undefined;
  if (DOCUMENTS[type].form === "stock")
    return (
      <StockEntry
        type={type as "stockJournal"}
        initial={document && stockDraftFrom(document, w)}
        {...common}
      />
    );
  if (DOCUMENTS[type].form === "items" && (!document || items))
    return <ItemEntry type={type as ItemDocumentType} initial={items} {...common} />;
  return (
    <MoneyEntry
      type={type as "receipt"}
      initial={document && moneyDraftFrom(document, w.masters)}
      {...common}
    />
  );
}

export function NewDocument({ type }: { readonly type: DocumentType }) {
  const w = useWorkspace();
  const go = useGo();
  const [saved, setSaved] = useState<PostingResult>();
  const message = saved && savedMessage(saved, w);
  if (!w.may.create.includes(type))
    return (
      <Screen title={DOCUMENTS[type].name}>
        <Notice kind="problem">Your role does not allow this.</Notice>
      </Screen>
    );
  return (
    <Screen
      title={DOCUMENTS[type].name}
      actions={
        saved ? (
          <ActionButton keys="Alt+P" onClick={() => go.document(saved.document.id)}>
            Open {saved.document.number} to print
          </ActionButton>
        ) : undefined
      }
    >
      {message ? <Notice kind="done">{message.done}</Notice> : null}
      {message && message.warnings.length > 0 ? (
        <Notice kind="warning">{message.warnings.join(" ")}</Notice>
      ) : null}
      <Form key={type} type={type} onSaved={setSaved} />
    </Screen>
  );
}

export function AlterDocument({ id }: { readonly id: string }) {
  const w = useWorkspace();
  const go = useGo();
  const [reason, setReason] = useState("");
  // Always fresh: altering an old copy would only be refused.
  const query = useQuery({
    queryKey: ["figures", "document", id, "alter"],
    queryFn: () => w.api.document(id),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  useShortcuts({ Escape: () => go.document(id) });
  return (
    <Loaded query={query}>
      {([document]) =>
        document ? (
          <Screen title={`Alter ${DOCUMENTS[document.type].name} ${document.number}`}>
            <Form
              type={document.type}
              document={document}
              altering={{ document, reason }}
              onSaved={() => go.document(id)}
            />
            <TextField
              label="Why it changed"
              value={reason}
              onChange={setReason}
              maxLength={500}
              hint="Kept in the audit trail"
            />
          </Screen>
        ) : null
      }
    </Loaded>
  );
}
