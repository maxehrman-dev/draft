# Security

Apps get attacked within hours of launch (one case 3 hours, another 45 minutes); scanners sweep new sites and repos automatically. The coding agent saying "it's secure" is not a check. AI code has shipped with a literal `// TODO: auth`. Most checks below can be done logged out in an incognito window.

## The 3 five-minute checks (run first)

1. **Secrets in code.** Search the codebase and the built frontend for key-shaped strings (`sk-`, `key`, long random strings), especially in files sent to the browser. Anything in the bundle is public.
2. **Logged-out access.** In incognito, open dashboard, admin and API URLs directly. Anything private that loads has no server-side auth check.
3. **Single quote in every input.** A database error or stack trace means input reaches a query unsafely.

## Secrets
- Keys only server side in env vars; the frontend talks only to your backend. Leaked keys have produced bills from $180 to $82,000 in two days.
- Scan git history, not just HEAD. Revoke and rotate anything ever committed (revoking matters more than deleting). `.env` in `.gitignore`.
- Never give the coding agent production database credentials; use staging.
- Fetch your own `/.env` and `/.git/` in production; anything but a 404 or block is critical.
- No tokens or personal data in `localStorage` (readable by any script, never expires). Sessions in HttpOnly cookies; localStorage only for harmless preferences.

## Authentication
- Passwords hashed with bcrypt or argon2, never plaintext, MD5 or SHA1. If you can read passwords in the table, so can an attacker.
- Sessions signed (signed cookies or properly verified JWTs); editing `userId=1043` to `1` must fail.
- Sessions expire (e.g. 7 days) with refresh token rotation.
- Cookies `HttpOnly`, `Secure`, `SameSite`.
- CSRF protection on state-changing requests.
- Reset links single-use and expiring. Test: use one, click it again.
- Rate limit reset requests (e.g. max 3 per email per hour) and code verification.
- No user enumeration: one generic message ("If an account exists..."), plus rate limits and CAPTCHA on login, signup, forgot password.
- 2FA, especially for admins. The code exists only in the SMS/email, never in the UI or API response; single use; rate-limited verification.
- No session state in URLs. Test: open your logged-in URL logged out and as another user.
- Prefer an established auth provider over hand-rolled auth.

## Access control (largest category)
- **IDOR:** every route verifies the logged-in user owns the requested object. Test: two accounts, change an ID in the URL or API call by one.
- `/admin` and similar paths: server-side role checks before page or data is sent.
- Permissions enforced on the server, not by hiding buttons. "UI security = no security."
- No mass assignment: signup accepts an explicit allowlist of fields; the server decides roles.
- Every API route checked logged out; page protection does not protect the API underneath.

## Database
- Supabase: Row Level Security on for every table (including those made in the SQL editor), with ownership policies. The anon key is public by design; RLS is the lock. Watch views that bypass RLS.
- Two-account test for reading and editing each other's records via UI and API.

## Input and injection
- Validate server side; client validation is a courtesy.
- Parameterized queries everywhere.
- XSS: escape all output, restrict uploads (SVG can carry script), add a CSP.
- Never pass user input to shell commands.
- Prompt injection against in-app AI: give the model the smallest set of actions, require server-side approval for anything touching money or data, treat model output as untrusted input.

## Rate limiting and abuse
- Rate limits on every endpoint; login, signup and AI routes first (credential stuffing, unbounded AI bills).
- CAPTCHA or bot protection on public forms; request payload size limits.

## Payments and webhooks
- Verify webhook signatures with the provider SDK before processing; add replay protection.
- Trust only verified server-side webhook events, never a client "payment complete" signal.
- Never store raw card data; route through the processor.

## Classic attacks, one-line fixes
1. SQL injection: parameterized queries.
2. XSS: escape output plus CSP.
3. CSRF: tokens plus SameSite cookies.
4. DDoS: rate limiting plus CDN/WAF.
5. Man in the middle: HTTPS everywhere, redirect HTTP.
6. Brute force: lockouts, rate limits, MFA.
7. Phishing: MFA limits damage.
8. Session hijacking: HttpOnly and Secure cookies, rotate session on login.
9. Path traversal (`../`): normalize paths and check against an allowlist of folders.
10. Clickjacking: `frame-ancestors 'none'` in the CSP.

## Config, uploads, errors
- CORS restricted to your own production domain.
- Redirect targets (`next=`) validated against an allowlist of internal paths.
- Standard security headers; HTTPS forced.
- Private storage buckets with per-user policies. Test: open an uploaded file URL logged out.
- Uploads: check actual file contents, not the name (`selfie.jpg.php`); store where they can't execute; size cap (e.g. images only, under 5MB).
- Generic user-facing errors; stack traces and details in server logs only.
- Debug mode off; no `console.log` of user data or tokens in production.
- Logging and monitoring: failed logins, admin actions, spike alerts, error tracking.
- `npm audit`, update vulnerable packages, delete unused ones.

## Audit work order (paste to the coding agent, then verify yourself)

"Audit this app for security and fix each of these: hide all API keys and check environment variables, protect admin routes, make sure authentication is real, verify user access on every route, sanitize all form input, protect against XSS, add rate limiting, secure every API endpoint, check CORS settings, add security headers, turn off debug mode, update dependencies and remove unused packages, check for exposed files, secure database access, hash passwords properly, check git history for leaked secrets, then run a full security audit and list what you changed."

Then verify a sample yourself with the five-minute checks and the two-account IDOR test. An audit finds about half the bugs per run; run it again before every launch. If a claimed fix still fails, send back the exact test and result and ask for the root cause and any other routes with the same pattern.
