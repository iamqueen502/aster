# Aster

A birth-chart tutor: it computes real planetary positions from your birth
details, then teaches you to read them one rule at a time.

Positions come from [astronomy-engine](https://github.com/cosinekitty/astronomy),
and the birth clock is converted through the time zone's historical rules, so a
chart computed for 1990 in New York accounts for the DST rules in force then.
Every placement is shown with the rule behind it, the reading it produces, and
the arithmetic that connects the two — nothing is asserted without its working.

## What it does

- **A wheel** with planets, signs, houses, angles and aspects, drawn from the
  computed chart rather than a picture.
- **Pinned cards** for each placement: the rule, your data, the reading.
- **Three lessons** — signs as styles, houses as arenas, planets as drives.
  Each asks a question about *your* chart before it reveals anything, and the
  houses lesson stays shut when no birth time was given, because without one
  there is no honest way to place houses.
- **Saved charts.** Guests keep theirs in the browser; signed-in visitors get
  them stored per account in D1. Editing updates the open chart rather than
  creating a second copy, and there is exactly one write path in the client.

## Run and check

```sh
bun install
bun run dev        # http://localhost:3000
bun run typecheck
bun test
bun run build
bun run smoke:worker   # boots the built worker in workerd
bun run smoke:browser  # drives the shell in Chromium against bun run dev
```

The dev server binds to `0.0.0.0` and runs the Worker with a local D1 database.
With no auth configuration on a loopback origin a single, clearly labelled
local preview identity is used; that fallback never applies on a hosted origin.

## Layout

- `src/shared/astro.ts` — ephemeris, time zones, houses, angles, aspects.
- `src/shared/content.ts` — the interpretation text and its provenance.
- `src/client/ChartWheel.tsx` — the wheel and its legend.
- `src/client/Learn.tsx`, `src/client/lessons.ts` — the lesson player and its
  three lessons, keyed per chart because every question quotes the chart.
- `src/client/store.ts` — profiles and progress, one write path.
- `src/worker/` — Hono API, D1 access, sign-in, place lookup.

## Tests

`bun test` covers the chart math against independent astronomy checks (a known
Sun position, DST conversions including clock readings a change repeated or
skipped, the Ascendant on the horizon, the Midheaven at transit, house
invariance), the API's authentication, ownership and validation
rules against a real local D1 database, and the client's single-write-path
behaviour for both guests and signed-in users, including a lesson step whose
account write failed being retried on the next load instead of lost. A rendered
test in a DOM opens Learn while the saved step is still in flight and checks the
player lands on that step rather than staying at the first one. Rendered checks
also feed the reading page a birth time the clock repeated and one it skipped,
then assert the warning and the time the chart used both reach the markup, inside
a polite, atomic live region so a screen reader receives the note. Rendered
checks also open the reading page and assert the two tabs name the panel they
control and answer the arrow keys, that its load state arrives in a status
region, and that "Edit details" says whether its panel is open. The same
rendered checks assert the Learn tablist names its panel and follows the arrow
keys, and that the profiles page's notices — its load state and the charts
brought over from this device — arrive in one status region. Rendered
checks also assert the wheel is a single tab stop with named, pressed sectors
and arrow keys between them, and that the birth form marks and explains the
field it rejected and announces its place search. Rendered checks also
assert the skip link moves focus past the header and that a route change lands
focus on the new page's heading. Rendered checks also assert that a lesson's
answer result and a new wheel selection are announced in a status region, and
that the sector the wheel opens on is not announced again. When
the account's chart request fails, rendered checks assert the page says so and
retries rather than presenting an empty account. Rendered checks also assert
that a session check that fails is not reported as being signed out: it says
so, offers a retry, and reads nothing from or writes nothing to this device in
the meantime. And that deleting a chart asks first — the safe answer holds
focus — then moves focus to the chart that takes its row, or to the page
heading when none is left. And that bringing this device's charts into an
account keeps their ids: a failure partway leaves only the charts still owing,
a retry adds no second copy, and each chart's lesson progress arrives with it.

Those tests import the app factory with an injected identity, which leaves the
deployed path uncovered. `bun run smoke:worker` closes that gap: it loads
`dist/web_app/index.js` into workerd through Miniflare with the same asset and
D1 bindings the Worker gets, and checks the static files and SPA fallback, the
API, the session cookie, a full sign-in → save → sign-out cycle, and a Worker
deployed with no auth configuration. Sign-in runs against a local stand-in
OpenID provider that implements discovery, PKCE, token exchange and revocation,
so the wiring is exercised without Freebuff credentials. It does not test
Freebuff's real issuer, a real consent screen or a real account; those need a
deployed origin and a browser.

`bun run smoke:browser` runs a Playwright test whose own server setting boots
`bun run dev` (or reuses one already running): in Chromium it tabs to the skip
link, presses Enter and checks the main region has focus, then follows the
Profiles link and checks the new page's heading has focus — the two behaviours
a DOM test can only imitate. It also seeds one local chart with a lesson step,
presses "Bring them into my account" and checks the chart and its step reach
the account, that the row is listed once, that nothing is left on this device,
and that a reload neither duplicates it nor offers the import again. It needs
`bunx playwright install chromium` once on a machine with a browser's
libraries, and it does not cover Safari, Firefox or a screen reader.

## Limits

Readings are a way of reading an old tradition, not a measurement. The app does
no numerology, no "frequency" or chakra work, and nothing medical, legal or
financial; the footer says so. Charts without a birth time say plainly that the
Moon's sign may be uncertain and that the Ascendant and houses are unavailable.
