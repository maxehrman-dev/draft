# Launch Readiness: Under the Hood, Missing Basics, SEO, Legal

These are invisible in a design screenshot, which is why they survive. Reviewers, investors and skeptical users check them in minutes.

## Under the hood tells (websites)
- Custom domain (not `*.vercel.app`), real favicon set, real `<title>` (not "Vite + React").
- Unique title and meta description per page, full Open Graph set with a real `og:image`, structured data where it applies, canonical tag, `sitemap.xml`, `lang` on `<html>`, exactly one H1 with headings in order, alt text on meaningful images.
- View source shows real content (not an empty shell). Zero red console errors on load. No source maps in production. Bundle audited and code split.
- Custom 404 in the site's design linking back to real pages. `llms.txt` present. `robots.txt` set deliberately (don't accidentally block search or AI crawlers you want).
- Client-side rendering: important public pages rendered on the server or statically so crawlers see them; verify with Lighthouse and Search Console URL inspection.
- Terms, Privacy, legal footer present and linked.
- One canonical URL per page; redirect www/non-www, http/https, trailing slash variants; internal links and sitemap use that exact URL.

## Missing basics
- **Real auth:** sign up, sign in, sign out, password reset, email verification all working end to end. Test as a stranger, including that the old password stops working after reset.
- **All states:** loading, empty, error, success on every screen; custom 404; short onboarding (welcome, the one thing, the first action).
- **Legal and safety:** Terms and Privacy at stable URLs linked in footer, signup and settings; cookie consent with a real reject; if users post content, a report button, moderation queue and DMCA page; in-app delete account that actually deletes or anonymizes data.
- **Feedback loop:** real contact email that someone reads, in-app bug report, analytics and error monitoring set up and verified with a test session and a test error.
- **No dead ends:** audit every footer item, settings row, menu entry and button, logged in and out. Build the destination or remove the link. No "coming soon" screens.
- **Splash / first moment** as a designed brand beat, never adding time beyond the real load.
- **App store rules (native only):** Apple IAP for digital goods, Sign in with Apple when offering Google, current screenshots disclosing paid features, working demo login, works on iPad.
- **Processor and platform viability:** read the payment processor's restricted business list before building; cap email sends and requests so hosting/email providers don't flag the account.

## SEO pass (20 items, verify each)
sitemap.xml built and submitted; robots.txt; no stray `noindex`; canonical on every page; unique meta title and description; one H1; heading order; alt text; schema markup; internal links between related pages; no broken links; compressed images; Core Web Vitals checked in Lighthouse; mobile layout verified; HTTPS enforced; clean URL slugs; OG image; Google Search Console verified; `llms.txt`.

## AEO (answer engines)
Allow AI search crawlers in robots.txt; submit the sitemap to Google and Bing (Bing feeds other answer engines); add `llms.txt`; publish pages answering real customer questions with real prices; FAQ schema on those; earn mentions on pages answer engines cite; keep name, prices and details identical everywhere; ask the major engines your customers' questions monthly and check whether you appear.

## Launch day
Verify Google Search Console and Bing Webmaster Tools; analytics installed and confirmed in real time; PageSpeed Insights on main pages; Google Business Profile if local; automatic daily backups on, with one test restore.

## 20 small features real sites have
Add only where they fit the product: site search; back to top (after one screen of scroll); copy buttons with "Copied" feedback; print stylesheet (hide nav, keep totals and key details); skip to content link; password visibility toggle labeled for screen readers; last updated date from the real modified date; scroll progress bar on long articles; sticky header with scroll margin; UTM tags on campaign links; floating contact button that never covers a primary action; expandable FAQ from real questions only; cookie banner with real reject; dark mode toggle defaulting to system and remembered; proper mobile menu at full tap size; hover states on all interactive elements (hover-capable devices only); form success and error states preserving input; confirmation or undo for destructive actions.

## Legal exposure

Figures below are as stated by the source reel, per violation, and are not verified legal advice. The takeaway holds regardless: each is a cheap fix once and expensive later.

- **COPPA (under 13):** age or date-of-birth question before collecting other personal data; block under-13 with a neutral message that doesn't coach retrying. Building for kids needs real legal advice. (Post: $53,000 per child.)
- **Google Fonts from Google's servers:** sends visitor IPs to Google (2022 Munich ruling, €100 per visitor per the post). Self host woff2 files with `@font-face`; verify no request to a Google fonts domain.
- **Session replay on by default:** off by default; if kept, mask all inputs and exclude checkout and account screens; disclose it. (Post: $5,000 per session under California wiretapping law.)
- **CAN-SPAM:** every marketing email has a working unsubscribe link and a real physical address; transactional mail in a separate stream. (Post: $53,000 per email.)
- **Auto-renewal disclosure:** price, period, that it renews, and how to cancel, right next to the subscribe button; cancellation available in settings without contacting support. Otherwise renewals become refundable.
- **DMCA agent:** if you host user content, register a designated agent with the US Copyright Office (about $6), publish a DMCA page with contact and takedown process. (Post: up to $150,000 per image without it.)

Audit prompt: "Audit this app for legal exposure and fix each of these: age gate on signup, self host all fonts, session replay off by default with masked inputs, unsubscribe link and physical address on every marketing email template, renewal terms and cancel instructions next to every subscribe button, DMCA policy page with a placeholder for our registered agent. List every change and the file it touched." Then spot check each item yourself.

## Website legal checklist
- Refund Policy page linked from footer and checkout; the owner supplies the terms, don't invent them.
- Data minimization: for every signup field, permission and analytics event, name the feature that needs it; remove the rest.
- Third-party embeds and analytics: load the site with the network tab open, list every external domain and what it collects, reconcile with the Privacy Policy.
- Real business name, contact and address where required, identical everywhere.
- Image copyright: inventory every image with its source; replace anything of unknown origin.
- Unsupported claims: list every number, testimonial, logo, comparison and guarantee with its evidence; remove or rewrite what has none.
- Keyboard-friendly forms: logical tab order, visible focus, connected labels; complete signup and checkout without a mouse.
- Clear button labels on signup, checkout and subscription, including amount and renewal where relevant.
- Overlap: Privacy and Terms accurate (generators like Termly or Iubenda), cookie consent, accessibility, alt text, contrast 4.5:1.
