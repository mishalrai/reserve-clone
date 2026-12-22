# Security Findings

Every issue found by review or testing is recorded here, including fixed ones. Severity:
Critical · High · Medium · Low · Info. Any open Critical or High finding blocks release.

| ID | Date | Severity | Component | Finding | Status | Remediation | Verification |
|---|---|---|---|---|---|---|---|
| SF-01 | 2026-12-22 | High | auth | A password set on an unverified account survived when someone else later proved ownership of the email (register → verify, or code sign-in), letting the first registrant sign in afterwards | Fixed | Verification now needs the registration password as well as the code; re-registering an unverified email replaces the pending password; code sign-in on an unverified account clears the password and sessions | `auth.int-spec` "a password planted before verification…", "code sign-in on a never-verified account…" |
| SF-02 | 2026-12-22 | High | auth / MFA | Second-factor guesses shared the password failure counter, which a successful password sign-in reset, allowing unlimited TOTP guessing | Fixed | Separate `mfaFailedCount` / `mfaLockedUntil`, cleared only by a correct code | "signing in again with the password does not reset the second-factor lock" |
| SF-03 | 2026-12-22 | Medium | auth / sessions | Customer sessions were stored as second-factor-verified, so a customer promoted to staff kept a session that skipped MFA | Fixed | All sessions start unverified; the guard demands MFA from staff only. Role changes must also revoke sessions (to do in user management, ADM-02) | "a customer promoted to staff cannot use a session opened as a customer" |
| SF-04 | 2026-12-22 | Medium | auth | Failed-login counter was read-modify-write; parallel guesses could undercount and a failure could clear an existing lock | Fixed | Atomic increment; lock only ever set on the failure path | "counts every one of several simultaneous wrong passwords" |
| SF-05 | 2026-12-22 | Medium | auth / codes | Requesting a new one-time code reset the five-guess allowance | Fixed | Daily cap of 15 wrong guesses per identifier and purpose across all codes; no codes issued or accepted past it | "asking for new codes does not buy more guesses" |
| SF-06 | 2026-12-22 | Medium | auth / MFA | A TOTP code could be replayed within its validity window | Fixed | Last used time-step stored; a code is accepted only for a later step, by conditional update | "an authenticator code cannot be used twice" |
| SF-07 | 2026-12-22 | Medium | auth | A distinct "locked" response revealed that an account exists | Fixed | Locked accounts answer with the generic sign-in error; the owner is emailed | "locks the account after repeated failures…" |
| SF-08 | 2026-12-22 | Medium | notifications | One-time codes and reset links sat in the delivery log in plain text until sent, and indefinitely if delivery failed; provider error text was stored | Fixed | Sensitive bodies encrypted at rest for real providers, erased after sending or final failure; only the error class is stored | "stores one-time content encrypted for real providers…" |

Source: automated review of commit 1 (auth foundation). Only the auth and notification
modules have been reviewed so far.
