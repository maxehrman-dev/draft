# The Tells: Visual, Copy, Layout

If a stranger spots two or three of these in five seconds, the app reads as vibe coded. Format per item: the tell, why users notice, the fix.

## Visual tells

1. **Purple gradients.** Purple to blue gradients, purple plus black schemes, gradient hero text, grain over gradients. The model's default for "modern". Users have seen the same gradient on dozens of products, so it reads as a template. Fix: flat neutral background, one brand color used only on primary buttons and links. Prompt: "Flat background in [neutral]. No gradients anywhere. The only saturated color is [brand], only on the primary button and links."
2. **Blue or purple as the base palette.** Makes the product interchangeable. Fix: brand colors chosen from the product's world (finance can be deep green, food warm red). "Base palette: [hex codes]. No blue or purple base color."
3. **Glassmorphism, glow, blurred orbs, dot grids.** Decoration that carries no information reads as filler and as a demo. Fix: remove every element that communicates nothing. An empty section needs real content (screenshot, number, quote), not a glow.
4. **Colored borders and colored left stripes on every card.** When every card shouts, the accent means nothing. Fix: one neutral hairline border per card; hierarchy from type size and spacing; accent reserved for the single most important element.
5. **Drop shadows on everything.** Nothing grounded, a stack of stickers. Fix: default to no shadow. Separate with spacing and hairlines. Shadows only on things that truly float (menus, modals, sheets), subtle and consistent.
6. **Sparkle icon on every AI button.** "If every button sparkles, none stand out." Fix: label by outcome, verb first ("Summarize notes"), not technology ("Ask AI", "Magic"). Drop the sparkle unless one feature genuinely needs an AI marker.
7. **Default icon set and untouched component library.** Recognizable radius, padding and focus ring. Fix: keep the library but change its fingerprint: your radius, button padding and weight, brand color, and swap the most visible icons.
8. **Pill buttons everywhere.** Shape is hierarchy; one shape for all gives no signal. Fix: one button radius (8 to 12px reads more serious than a full pill). Pills only for tags and filter chips. Tertiary actions as plain text.
9. **Large soft radius everywhere, mismatched nested radii.** Inner corners bulging past the parent feel subtly wrong. Fix: one radius scale, and inner radius = outer radius minus the padding between them.
10. **Hand-rebuilt platform chrome** (fake tab bar, homemade header). Feels off in the hand even when screenshots look close. Fix: use real platform components where they exist; spend custom effort on content.
11. **No real imagery.** Abstract shapes, stock, AI visuals instead of the actual product. Fix: real screenshots of the real UI. A rough real image is evidence; a perfect fake is not.
12. **Broken dark mode.** Low contrast, white cards hardcoded `#fff`, toggle that breaks layout. Fix: semantic surface tokens (background, surface, surface raised, text primary, text secondary, border) assigned per mode. Dark surfaces are dark greys, not pure black. Open every screen in dark mode before shipping.
13. **Every screen gets the same layout.** "The tell was never the gradient. It was every screen getting the same layout." Fix: design per screen from the content out. A settings page, a feed and a checkout should not share a skeleton.

## Copy tells

1. **Emoji in every heading.** Lowers the perceived seriousness, especially for money, health or work. Fix: plain headings, features as testable facts ("Syncs in under a second across phone, web and desktop", not "Blazing fast").
2. **Emoji as icons or inside buttons.** Render differently per platform, can't be tinted, misalign with text. Fix: a real icon set at one weight, or text only.
3. **Em dashes everywhere.** A recognized chatbot fingerprint; readers discount the whole page. Fix: short sentences, one idea each. Split rather than glue clauses.
4. **"It's not X. It's Y." taglines.** Says nothing, commits to nothing. Fix: concrete outcome plus mechanism ("Plan your week in 5 minutes. Drag tasks onto your calendar and it finds the free time.").
5. **Made up stats** ("10x faster", "99.9% uptime", "Trusted by 10,000+ teams"). Discounted on sight, and a false specific claim is a legal problem. Fix: one real attributed quote, or nothing.
6. **Fake testimonials and social proof** (AI faces, unauthorized logos). Discoverable by reverse image search, and it ends credibility permanently. Fix: no testimonial section until real ones exist. Use what is true: the builder's own name, a real waitlist count, who it is being built with.
7. **Buzzwords** ("powerful yet intuitive", "streamline your workflow", "unlock your potential", "seamless", "elevate"). Test: could a competitor paste this onto their site unchanged? If yes, rewrite with a specific verb and object from the product.
8. **Default fonts** (Inter, Geist, Space Grotesk, Space Grotesk plus Instrument Serif, random serif italic accents). Fix: deliberate choice, one heading font and one body font, recorded in the design rules so it is not re-decided per screen.
9. **Checkmark bullets in threes.** Real products have uneven amounts to say. Fix: lists as long as the content needs, lead feature gets more space, checkmarks only in real checklists like plan comparisons.
10. **Unneeded FAQ** of invented questions. Fix: no FAQ until real questions exist; then build it from support emails verbatim, including uncomfortable answers.
11. **Raw error text** (stack traces, "undefined is not a function", bare "Error 500"). Kills trust at the moment of failure and leaks internals. Fix: a human sentence saying what happened and what to do next, plus a recovery path. Technical detail goes to server logs.
12. **Filler badges and redundant labels** ("New", "Featured", a label repeating the headline). Test: what does the user know after reading it that they didn't before? Nothing means delete. Keep badges only for real, verifiable states.
13. **Random italic words and decorative mono.** Emphasis is a signal; misused, it hides real emphasis. Fix: italics only where you'd lean on the word aloud; mono only for code, aligned numbers and literal data.

## Layout tells

1. **Three equal feature cards in a row.** Refuses to rank anything. Fix: one wide lead feature with a screenshot or demo, smaller secondary items, cut the filler third.
2. **One layout for everything** (headline, button, three boxes, repeated). Fix: each section gets the structure its content wants (table for comparison, column for story, single number for price). If two sections in a row share a skeleton, redesign one.
3. **Bento grids.** Now signals the template. Fix: only if items truly differ in importance and each box holds real content (live demo, real chart). Otherwise one strong feature block plus a simple list.
4. **Badge or pill above the hero headline.** Pushes the headline down for the least important sentence. Fix: delete unless it is a specific, linked, real announcement.
5. **Fake terminal hero** for a non-developer product. Fix: show the real product doing its main job.
6. **Three pricing tiers by default** with a fake "Most Popular". Fix: show the plans you actually have. One plan gets one plain price.
7. **Uneven spacing and floating elements** (23px here, 49px there). Fix: one spacing scale (4, 8, 12, 16, 24, 32, 48, 64), large gaps between sections, tight gaps within groups.
8. **Every row its own card on mobile.** Fix: grouped inset list with hairline dividers and one radius on the group.
9. **Homemade header breaking back navigation, web-style modals in an app.** Fix: standard back behavior and bottom sheets; test back and dismiss gestures on every screen.
10. **Hero H1 filling the whole mobile screen.** Fix: explicit mobile headline size; headline, one support line and the primary button fit above the fold at 390px.
11. **Broken mobile:** overlapping text, layout breaking at large text sizes, content under the notch or Dynamic Island, keyboard covering the field or CTA, wrong keyboard type. Fix: test smallest and largest sizes and largest system text, respect safe areas, scroll the focused field above the keyboard, set `type`/`inputmode` per field (email, tel, numeric, url).
12. **Polished homepage, broken product.** Fix: audit the signed-in app with the same rigor; click every button; design loaded, loading, empty and error states for every screen.
13. **Footer links that go nowhere.** Fix: click every footer link before launch. If the page doesn't exist, remove the link.
14. **Eyebrow text over every headline** ("OUR FEATURES"). Fix: delete by default; never stack an eyebrow and a badge over the same heading.
15. **Failing the 3 second test.** A visitor must get what it is, who it is for, and what to do next in one look. Fix: hero as a repeatable sentence ("[Product] helps [who] do [outcome]") with a primary button naming the next action. Test it: show for 3 seconds, hide, ask those three questions.
