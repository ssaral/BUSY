/** Saving a document once, however many times the key is pressed or the network drops. */
import type { AnyDocument, DocumentInput, PostingResult } from "@distro/api";
import { formatDate, formatQuantity, formatRupees, type Paise, type Quantity } from "@distro/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { DOCUMENTS } from "../documents.ts";
import { ids, nameOf, useWorkspace, type Workspace } from "../workspace.tsx";

export interface Altering {
  readonly document: AnyDocument;
  readonly reason: string;
}

/** What was saved, and anything the user should know about it. */
export function savedMessage(
  result: PostingResult,
  w: Workspace,
): { done: string; warnings: string[] } {
  const { document, warnings } = result;
  return {
    done: `${DOCUMENTS[document.type].name} ${document.number} of ${formatDate(document.date)} saved.`,
    warnings: warnings.map((x) =>
      x.code === "NEGATIVE_STOCK"
        ? `${nameOf(w.masters.items, x.itemId)} is now ${formatQuantity((x.quantity ?? 0) as Quantity)} in ${nameOf(w.masters.godowns, x.godownId)}.`
        : `${nameOf(w.masters.ledgers, x.ledgerId)} is over the credit limit by ${formatRupees((x.excess ?? 0) as Paise)}.`,
    ),
  };
}

export function useSaving(
  altering: Altering | undefined,
  onSaved: (result: PostingResult) => void,
) {
  const { api } = useWorkspace();
  const queries = useQueryClient();
  // The same id and key are sent again after a failure, so a retry can never post twice.
  const attempt = useRef({ id: altering?.document.id ?? ids.next(), key: ids.next(), body: "" });
  return useMutation({
    mutationFn: (input: DocumentInput) => {
      const body = JSON.stringify([input, altering?.reason]);
      if (attempt.current.body !== "" && attempt.current.body !== body)
        attempt.current = { ...attempt.current, key: ids.next() };
      attempt.current = { ...attempt.current, body };
      const { id, key } = attempt.current;
      if (!altering) return api.post(id, input, key);
      const reason = altering.reason.trim();
      return api.alter(
        id,
        { version: altering.document.version, input, ...(reason === "" ? {} : { reason }) },
        key,
      );
    },
    onSuccess: async (result) => {
      attempt.current = { id: ids.next(), key: ids.next(), body: "" };
      onSaved(result);
      await queries.invalidateQueries({ queryKey: ["figures"] });
    },
  });
}
