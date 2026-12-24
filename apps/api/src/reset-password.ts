/**
 * Gives a user a new random password when they forgot theirs (ADR 0014).
 * Run it by hand: `node --env-file=.env apps/api/src/reset-password.ts someone@example.com`
 */
import { openOwner, replacePassword } from "@distro/db";
import { hashPassword, newToken } from "./secrets.ts";

const email = process.argv[2];
const url = process.env.OWNER_DATABASE_URL;
if (!email || !url) throw new Error("Give an email address, and set OWNER_DATABASE_URL");
const password = newToken().slice(0, 16);
const owner = await openOwner(url);
try {
  const found = await replacePassword(owner.sql, email, await hashPassword(password));
  console.log(
    found ? `New password: ${password}\nThey should change it after signing in.` : "No such user",
  );
} finally {
  await owner.close();
}
