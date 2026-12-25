/**
 * Invitations that can be withdrawn and never outlive a change to the person, sign-in attempts
 * counted before the password is checked, and an owner that two people at once cannot remove.
 */
import type { Migration } from "../migrate.ts";
import { N } from "../names.ts";
import { databaseFunction, table as t } from "./0001-first-schema.ts";

const S = N.schema;

export const saferPeople: Migration = {
  id: "0003-safer-people",
  statements: [
    // Counting first means that guesses sent all at once are still counted one by one.
    databaseFunction(
      "auth_begin",
      "p_email text",
      "table (id uuid, password_hash text, locked boolean)",
      `declare
    found_user ${t("user")}%rowtype;
    is_locked boolean;
  begin
    select * into found_user from ${t("user")} u where u.email = lower(p_email) for update;
    if not found then return; end if;
    is_locked := coalesce(found_user.locked_until > now(), false);
    if not is_locked then
      update ${t("user")} u set
        failed_logins = case when u.failed_logins >= 4 then 0 else u.failed_logins + 1 end,
        locked_until = case when u.failed_logins >= 4 then now() + interval '15 minutes' end
        where u.id = found_user.id;
    end if;
    return query select found_user.id, found_user.password_hash, is_locked;
  end`,
    ),
    `drop function ${S}.auth_find(text)`,
    `revoke all on function ${S}.auth_begin(text) from public`,
    `grant execute on function ${S}.auth_begin(text) to ${N.appRole}`,

    `grant update (expires_at) on ${t("invite")} to ${N.appRole}`,
    // Someone switched off or given another role cannot undo it with an older invitation.
    databaseFunction(
      "end_open_invites",
      "",
      "trigger",
      `begin
    update ${t("invite")} set expires_at = now()
      where tenant_id = new.tenant_id and accepted_at is null and expires_at > now()
        and email = (select u.email from ${t("user")} u where u.id = new.id);
    return null;
  end`,
    ),
    `revoke all on function ${S}.end_open_invites() from public`,
    `create trigger invites_end after update on ${t("member")} for each row execute function ${S}.end_open_invites()`,

    // The lock makes two owners who remove each other at once take turns, so one is refused.
    databaseFunction(
      "keep_an_owner",
      "",
      "trigger",
      `begin
    perform 1 from ${t("organisation")} where id = new.tenant_id for update;
    if not exists (select 1 from ${t("member")} where tenant_id = new.tenant_id and role = 'owner' and active) then
      raise exception 'An organisation needs an owner' using errcode = 'DS422';
    end if;
    return null;
  end`,
    ).replace("create function", "create or replace function"),
  ],
};
