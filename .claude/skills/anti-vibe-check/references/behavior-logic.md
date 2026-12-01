# Behavior and Logic

Root cause: the AI builds only the happy path, for a user who does everything right, once, on a good connection. Real users do none of that. Behavior tells matter more than visual ones because users feel them within a minute.

## Behavior tells (how to detect, then fix)

1. **Everything refetches.** Navigate away and back; if the same content shows a loader again, there's no cache. Fix: client-side cache, render cached state instantly, refetch in background.
2. **Spinners on blank screens.** Throttle the network and watch. Fix: skeleton per list, card and detail screen, occupying the final layout's space.
3. **No offline handling.** Airplane mode, try the core action. Fix: queue writes locally, show "waiting to sync", replay on reconnect, never discard input.
4. **Double tap does it twice.** Tap submit, buy or send twice fast. Fix: disable plus loading state on tap, debounce, and server-side idempotency (keys or uniqueness constraints).
5. **Empty screens for new users.** Fresh account, look at every main screen. Fix: empty state with what belongs here, why it's empty, and the first action.
6. **No tap feedback.** Fix: pressed state on every tappable element within 100ms, loading state on the button when a request starts.
7. **Preferences wiped by updates.** Set preferences, redeploy or reinstall. Fix: durable storage keyed to the account, versioned local schema with migrations that carry values forward.
8. **Blocking "Success!" alerts, no haptics.** Fix: match confirmation to stakes (inline, toast, success screen); haptics on key confirmations in native apps.
9. **Buttons that spin forever or fail silently** on slow network, missing field, expired session. Fix: every async action has loading, success and error states, a timeout, a plain message and retry.
10. **No confirmation or undo for destructive actions.** Fix: confirmation naming the exact thing, or better an undo window, plus soft delete server side.
11. **No distinct states** (idle, hover, selected, disabled look the same). Fix: full state set on every interactive component.
12. **Random raw colors** for error, success, brand. Fix: semantic tokens, no raw hex in components.
13. **Hardcoded fonts, colors, spacing per screen.** Fix: tokens and shared components first, screens built from them.
14. **Text and targets too small.** Fix: 16px body, 44pt / 48dp targets, padded hit areas.
15. **Keyboard covers fields; wrong keyboard type.** Fix: correct `type`/`inputmode`/`autocomplete` per field, scroll focused field into view, test on a real phone.
16. **Raw errors, sometimes with table names and SQL.** Force failures and read what shows. Fix: catch at the boundary, plain message plus next step, details logged server side only, no debug overlays in production.

## Money and checkout

- **Prices trusted from the client.** Client sends only IDs and quantities; server looks up prices and computes totals. Ignore any client price.
- **Negative or absurd quantities.** Server validates whole numbers in a sane range on every cart and checkout request; reject the whole request on any bad line.
- **Unlimited coupon reuse.** Store a redemption record (user, code, order, time) at order placement; check it before applying; enforce caps, expiry and minimums server side.
- **Back during checkout double charges.** Idempotency key per checkout session carried on the payment request; payment step refuses already-paid orders.
- **Double submit.** Disabled button plus processing state, idempotency keys on payments, unique constraints (e.g. email) server side. Client-side disabling alone isn't enough (retries, refreshes, back).
- **Only the happy payment path tested.** Use provider test cards for decline, insufficient funds, 3D Secure, expired; test upgrade, downgrade, cancel. After each: what the user sees, what the account shows, and what the database says must agree.
- **Broken restore purchases / demo login.** Validate store receipts server side; test buy, delete, reinstall, restore; test demo credentials logged out before every review submission.

## Accounts and data

- **Email-link verification leaks signups.** One measured app lost about 1 in 7 (14% never confirmed, 0% after an hour). Fix: 6-digit code typed in the same screen, autofillable; never send a new user to another app to finish.
- **Delete then re-sign-up resurrects data or collides.** Define deletion per data type (hard delete vs anonymize and detach). Test: delete, re-register with same email, inspect every screen for ghosts.
- **Two devices at once.** Support multiple sessions deliberately, list them with "log out everywhere", make expiry a designed screen that preserves in-progress work.
- **Small changes break unrelated things.** Keep a written list of core flows (signup, login, main action, payment, settings, logout) and re-run all of them after every change.
- **Works on localhost, breaks in production.** Give the agent deployment context (ephemeral filesystem, env vars, storage, DB access); test on staging that mirrors prod. Uploads to local disk vanish on serverless.
- **Drafts and preferences wiped** by navigation, back, OS kill, updates. Persist on every change, restore automatically.
- **Fine at 10 users, dead at 1,000.** Load test core flows; cache, paginate every list, index searched fields, move email/AI/PDF work to background jobs.
- **No backups.** Daily automatic backups, 7 to 30 day retention, one real test restore.
- **Test data in production.** Audit for fake users, test orders, placeholder content, dev accounts; rotate any credential used in testing; separate prod and dev databases.

## 18 point stress test

Each probes a class of failure, not just the trick.

1. Back during checkout (idempotency, order state).
2. Emoji-only username (encoding; also accents, apostrophes, non-English).
3. Paste a 5,000 word bio (server length limits, layout under real content).
4. Upload in airplane mode (clear failure plus retry, no fake success).
5. Rotate mid flow (state survives layout rebuild).
6. Largest accessibility text size (buttons stay on screen).
7. Dark mode on every screen (hardcoded colors).
8. Tap Sign up twice (duplicate account protection).
9. Blank email field (specific message beside the field).
10. Single space as password (trim before validation).
11. Foldable or unusual aspect ratio, size change mid session.
12. Deny every permission (explain and keep working).
13. Sign in with a relay / hidden email (reset and support still work).
14. Quit onboarding halfway (resume or restart cleanly, never stranded).
15. Time zone set to Tokyo (stored with time zones, "today" correct).
16. Right-to-left language (layout mirrors correctly).
17. Throttle to slow data (progress, timeouts, nothing half loaded shown as final).
18. Delete and re-sign-up with same email, and log in on two devices at once.

Also from a second list: bad connection, back halfway through signup, close the app right after saving, very long name, `<script>` tag in the username.

## Interruption test (13)

Phones interrupt constantly; an app that only works uninterrupted only works in the demo.

1. Call arrives mid checkout (charged without booking). Reconcile payment state with the server on return.
2. Battery dies mid save. Save incrementally.
3. Switch apps during upload. Show the upload's real state on return.
4. Leave to copy a 2FA code. Login flow must survive the app switch and accept the code.
5. Screen locks during video. Resume from the same position.
6. Biometrics fail. Always offer a working fallback.
7. Low power mode. Defer syncs gracefully.
8. Alarm during recording. Keep the partial, tell the user.
9. Control Center or overlay. Form contents live in saved state.
10. Notification banner over a button. Keep critical actions out of banner zones; misdirected taps never destructive.
11. Headphones plugged in. Audio moves output and keeps playing.
12. OS kills the app in background. Relaunch restores place and work.
13. Return after 3 days to an expired session. Check validity on resume, show login before work, preserve in-progress input through re-login.

Underlying fix: persist drafts and progress on every change, restore before showing any screen, verify money states with the server after any interruption, treat expiry as a screen not an error.

## Case study: the password field

- Reward early, punish late: show progress as they type; errors only after leaving the field.
- Inline checks catch things like common passwords (`Password1!`) before submit.
- Chunk generated passwords into small groups.
- A shape that closes when strong beats a "weak/strong" label.
- Monospace so revealing characters doesn't shift the field.
- Feedback in two channels at once (visual plus sound or haptic).
- Textures and mascots only with a reason (privacy glass; mascot looks away on reveal).

## Case study: sign in screen

- Delete Sign In / Sign Up tabs; one flow detects the account by email.
- Social sign in (Apple, Google) as primary buttons; collapse email into "Continue with email".
- Delete greeting filler, move controls into thumb reach, replace gradient with real artwork.
- Keep Terms and Privacy links at the bottom.
- "Last used" badge on the method used last time, preventing duplicate half-accounts.

## The happy path trap

For every step of every flow ask: what does the user see when it fails, when it's interrupted, and when it half succeeds? Each answer needs three parts: a plain statement of what happened, a specific next action reachable from that screen, and a guarantee about their work and money (what was saved, what wasn't charged). If any answer is "nothing" or "an error code", that state doesn't exist yet. Have the AI list every error state and edge case, then manually try to break it with bad files and bad data.
