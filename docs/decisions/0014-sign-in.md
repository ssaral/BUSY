# 0014: Passwords, server sessions and invitations

- **Status:** Accepted
- **Date:** 2026-12-24
- **Stage / task:** S4.06

## Context

Office users sign in from a browser. Phones and desktops sign in once and then work offline. The plan proposed one-time codes by phone or email as well as a password.

## Decision

- **Email and password** of at least 10 characters, stored with **scrypt** (N=2^15, r=8, p=3) from Node itself.
- **Sessions live on the server.** The browser holds a random 256-bit token in a cookie that is `HttpOnly`, `Secure` and `SameSite=Strict`. The database stores only its hash. Sessions last 12 hours and can be ended at once.
- Every change must carry the web app's own `Origin`, so another website cannot act for a signed-in user.
- **Five wrong passwords lock an account** for a while, and sign-in is rate-limited per address. A wrong email and a wrong password get the same answer, in the same time.
- **People join by invitation.** The owner gets a one-time link that lasts 7 days and passes it on.
- **Devices get their own token** and number series prefix, and the owner can revoke them.
- The application's database role cannot read users or sessions. It can only call a few functions that each do one thing.

## Alternatives considered

- **One-time codes now:** needs a paid SMS or email service. The schema leaves room for it, and it should be added before the pilot, for password resets too.
- **JWTs:** cannot be cancelled before they expire without a server-side list, which is a session table again.
- **argon2:** slightly stronger, but needs a native dependency.

## Consequences

- **There is no "forgot password" yet.** Until codes exist, someone must run a database command to reset one.
- A session dies with its cookie. Offline sign-in for devices is designed in Stage 6.
