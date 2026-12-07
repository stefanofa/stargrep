# Stargrep design system

Stargrep's look is a soft lilac page with white rounded tiles, Fredoka for numbers and headings, Inter for text, one butter-yellow tile per page, and a small yellow star mascot.

`packages/ui/src/theme.css` defines the implemented tokens. This doc records their use and the design mockups in `design/renders/stargrep/`. Mockups include screens that the app does not implement.

## Principles in practice

The current search screens follow these rules.

- **Fast enough to feel local.** Keyword results render on each keystroke from the local library. Semantic results only append tiles after the ones already on screen. They never reorder a tile the user can see. The loading state is a skeleton in the final grid.
- **Show only what helps the next decision.** A result tile shows the repo, the reason it matched with the matched words marked, whether it is alive, stars, and when you starred it. Everything else lives in the repo detail panel.
- **Crafted, not busy.** One butter tile per page. The star mark sits in the header and at most once more per screen. No taglines, helper text, or captions. Copy exists only where a string has to exist.
- **No login wall.** Public stars pages work signed out. The current app has no network page.

## Tokens

Names follow Tailwind v4 theme variables, so they drop into `@theme` in `packages/ui` and use semantic names (`background`, `foreground`, `card`, `primary`, `muted`, `accent`, `destructive`, `border`). Stargrep adds `accent-soft`, `accent-strong`, `highlight`, `highlight-edge`, `success`, and `warning`.

### Color

| Token | Light | Dark | Use |
|---|---|---|---|
| `--color-background` | #F5F2FF | #15131F | Page ground |
| `--color-foreground` | #1E1B2E | #F2F0FA | Headings, names, primary text |
| `--color-card` | #FFFFFF | #201D2D | Tiles, inputs, panels |
| `--color-secondary-foreground` | #3A3550 | #C9C4DC | Reason lines and body text in tiles |
| `--color-muted-foreground` | #69647E | #9D97B5 | Dates, counts, labels |
| `--color-muted` | #EFEBFA | #2C2840 | Hairlines in tiles, bar tracks, skeletons |
| `--color-border` | #E4DDFA | #2C2840 | Rare outlines: archived tiles |
| `--color-primary` | #1E1B2E | #F2F0FA | Primary buttons (follow, go, claim) |
| `--color-primary-foreground` | #FFFFFF | #1E1B2E | Text on primary |
| `--color-accent` | #A78BFA | #B9A3FF | Active scope, active toggle |
| `--color-accent-soft` | #E9E2FF | #2E2847 | Chips, secondary buttons, avatar fills |
| `--color-accent-strong` | #5B3FCC | #C8B6FF | Matched words, links |
| `--color-highlight` | #FFD84D | #FFD84D | The one hero tile per page, the mascot |
| `--color-highlight-edge` | #E9B826 | #E9B826 | Mascot outline |
| `--color-success` | #2BB673 | #3CCB86 | Alive dot |
| `--color-warning` | #E8A317 | #F0B43A | Syncing, stale |
| `--color-destructive` | #E5484D | #FF6B70 | Errors only |
| `--color-ring` | #5B3FCC | #B9A3FF | Focus ring |

Text on the butter tile always uses the light-mode ink (#1E1B2E) and light-mode `accent-strong` (#5B3FCC) for matches, in both themes. Light `accent-strong` on butter has enough contrast; the dark value does not.

Avatar fills for initials avatars rotate through #FBD9C4, #DCD0FF, #F9D4E6, #CDEEDC with ink text. Real GitHub avatars replace them when available.

These color tokens back the rules above:

| Token | Light | Dark | Use |
|---|---|---|---|
| `--color-ink` | #1E1B2E | #1E1B2E | Text and the primary button on the butter tile |
| `--color-ink-secondary` | #3A3550 | #3A3550 | Secondary text on the butter tile |
| `--color-ink-accent` | #5B3FCC | #5B3FCC | Matches and the focus ring on the butter tile |
| `--color-avatar-1` to `-4` | #FBD9C4, #DCD0FF, #F9D4E6, #CDEEDC | same | Initials avatars and the repo monogram |
| `--color-plate` | #FFFFFF | #FFF6D6 | The disc behind the mascot on the butter tile |
| `--color-scrim` | #7860D2 at 26% | #0B0A12 at 60% | Behind the repo detail panel |
| `--color-image-edge` | black at 10% | white at 10% | The 1px outline on images |
| `--color-switch-track` | #8A84A3 | #77718F | A switch's track when off |
| `--color-switch-thumb` | #FFFFFF | #E4E0F2 | A switch's thumb, off and on |

The butter tile maps the semantic tokens onto these, so a component inside it needs no override: `foreground` becomes `ink`, `accent-strong` and `ring` become `ink-accent`, and `primary` becomes an ink button with white text.

The off switch track measures 3.55:1 against the card and 3.03:1 against a highlighted `muted` menu row in light mode, and 3.56:1 and 3.06:1 in dark mode, so an off switch keeps a visible edge. The thumb measures over 3.5:1 against the off track in both themes.

`--color-muted-foreground` is #69647E, not the #757089 used in the G13 render. On the lilac ground, #757089 at 13px fell just under 4.5:1. The next value, #6E6985, passed on the page and on white but fell to 4.46:1 on `muted` and 4.17:1 on `accent-soft`, where menus and pills put small labels. #69647E measures 4.81:1 on `muted` and 4.51:1 on `accent-soft`.

### Type

| Token | Value | Use |
|---|---|---|
| `--font-display` | Fredoka 600 | Numbers, headings, wordmark, repo names in tiles |
| `--font-sans` | Inter 400, 500, 600 | Everything else |
| `--font-mono` | JetBrains Mono | Code, CLI snippets, API keys. Not used in the main screens |
| `--text-label` | 11px, uppercase, letter spacing 0.08em | Small labels (STARRED, ARCHIVED, ONLY YOU SEE THIS) |
| `--text-tab` | 12px / 14px | The phone tab bar's labels, the one exception to the 13px floor |
| `--text-sm` | 13px / 16px | Meta lines in small tiles and list rows |
| `--text-meta` | 14px / `--leading-sm` 18px | Owner lines in small tiles, meta lines in the hero tile, chips, tabs, buttons |
| `--text-base` | 15px / `--leading-base` 22px | Reason lines in small tiles, body |
| `--text-lg` | 17px / `--leading-lg` 26px | Reason line in the hero tile, collection notes, text page body |
| `--text-title` | 22px / 28px | Repo names in list rows, empty tile headings on phones, the monogram in the panel |
| `--text-xl` | 24px / `--leading-xl` 32px | The query in the search tile |
| `--text-name` | 26px / 30px | Repo names in small tiles |
| `--text-2xl` | 30px / 34px | Tile numbers |
| `--text-3xl` | 36px | Wordmark, page headings, the repo name in the hero tile |
| `--text-4xl` | 40px / 44px | The star count in the hero tile |
| `--text-display` | 52px | Hero tile headline ("found 5!") |
| `--text-hero` | 120px | The one big number per page ("412") |

Display sizes take `--tracking-tight` (-0.02em). Names and headings below display size take `--tracking-snug` (-0.01em). Headings in Fredoka are lowercase ("found 5!", "pinned", "similar taste", "best rust tui libraries"). Nothing goes under 13px except uppercase labels at 11px and the phone tab bar's labels at `--text-tab`, 12px / 14px. The tab bar is the one exception: three labels sit under 24px icons in a 52px bar, the size phone tab bars use, and each label is a single word that the icon also carries.

Load Fredoka (600 only) and Inter (variable) from the app, with `font-display: swap`. Two families and four weights in total.

### Space, radius, layout

| Token | Value | Use |
|---|---|---|
| `--spacing-1` to `--spacing-4` | 4, 8, 12, 16px | Inside components |
| `--spacing-gap` | 20px | Gap between tiles, and between sections |
| `--spacing-tile-sm` | 22px | Right and bottom padding of small tiles |
| `--spacing-tile-top` | 26px | Top padding of the search tile and the hero tile |
| `--spacing-6` | 24px | Top and left padding of small tiles, bottom padding of the search tile and the hero tile |
| `--spacing-tile` | 28px | Side padding of the search tile and list rows |
| `--spacing-tile-lg` | 30px | Side padding of the hero and summary tiles |
| `--spacing-12`, `-16`, `-24` | 48, 64, 96px | Page top and bottom |
| `--radius-xs` | 8px | The `/` key hint in the search tile |
| `--radius-sm` | 12px | Repo monogram squares |
| `--radius-md` | 20px | List rows, menus, popovers, tooltips |
| `--radius-tile` | 28px | Tiles, the search tile, the detail panel |
| `--radius-full` | 999px | Chips, buttons, toggles, avatars |
| `--radius-item` | `--radius-md` minus 7.5px | Menu items, concentric inside a menu's 1.5px border and 6px padding |
| `--container-page` | 1200px | Page width |
| `--container-narrow` | 620px | Reserved for long text, such as docs and the privacy page. Inside the tile's 30px sides, `--text-lg` body runs about 70 characters a line |
| `--opacity-archived` | 60% | The star and the alive dot on archived and deprecated tiles |

Cards take squircle corners. Add `squircle` next to the card's `rounded-*` token class, such as `rounded-tile` or `rounded-md`; an arbitrary radius does not scale and comes out shallower: tiles, result rows, the detail panel, and the boxes inside it. Where the browser supports `corner-shape`, the corner becomes a squircle and its radius grows 1.84 times, so it cuts into the card as deep as the round corner did. Other browsers keep the round corner at the token's radius. Chips, buttons, toggles, menus, and tooltips stay round.

The grid is 4 columns at 1024px and up, 2 columns from 640px, and 1 column below. On phones the search input moves to the bottom of the screen, under the thumb, docked 8px above the tab bar, with chips just above it (artboard 18).

Small tiles take 24px padding at the top and left and 22px at the right and bottom. The hero tile takes 26px at the top, 30px at the sides, and 24px at the bottom. The search tile takes 26px at the top, 28px at the sides, and 24px at the bottom. A list row takes 20px (`--spacing-gap`) at the top and bottom and 28px at the sides.

Tiles have no borders and no shadows. Separation comes from the lilac ground showing between white tiles. Two shadows exist: `--shadow-panel` on the repo detail panel, over a lilac scrim, and `--shadow-dock` on the search field while it docks above a phone's tab bar.

## Components

Components live in `packages/ui/src/components`. Interactive controls use Base UI. Tiles, result layouts, the mascot, language bars, and the starred-by-week grid are custom components. Some controls exist only in the gallery.

| Stargrep piece | Built from | Notes |
|---|---|---|
| Tile | Custom `Tile` | Variants: `default` (card), `highlight` (butter, one per page), `quiet` (border, transparent), `archived` (no border, muted text, `--opacity-archived` on the star and the alive dot, so text keeps its contrast). Radius `--radius-tile`. No shadow. |
| Search tile | Custom `SearchTile` | Right under the person. On desktop one white tile: the borderless input, 24px regular, with a 22px search icon, then a 1.5px `muted` rule and the strip. `/` focuses it from anywhere, and the `/` hint gives way to the clear button once there is text. With no strip, as on a topic page, the desktop tile is the input alone, 64px tall with no rule. On phones the input docks 8px above the tab bar as one 48px white pill (`--shadow-dock`, 16px text, a 30px clear button), over a 10px fade of the page ground, and the strip stays in the page above the results. The tab bar and the dock take about 142px with the safe area. The query lives in the URL. |
| Filter chip | Custom `Chip` | `accent-soft` fill, 30px tall in the strip. "all", the three languages the answer on screen holds most, each with its count ("Rust 4"), and "archived 38" when the answer holds an archived repo GitHub still serves. The counts follow the answer: the library while browsing, the results while searching, and a chip filters the results too. A chip that is on stays, so a shared link can take it off. "all" takes every filter off. Removable planner filter chips are planned. |
| Person tile | `Tile` in `apps/web/src/components/person-tile.tsx` | On every stars page but the landing, yours included, and white on every page. A 96px avatar (56px on phones), the handle in Fredoka 36px (26px on phones) as the page's `h1`, then "starring since 2015 · last starred Aug 2 · on GitHub ↗" in 15px muted text (phones: "since 2015 · last starred Aug 2" at 13px). Desktop adds "mostly" and the four topics at least two of their stars carry, 28px `accent-soft` pills, each a link when the topic has a page. Share, then "+ follow" on anyone else's page, sit on the right. On phones follow fills a 42px row under the person with the share icon beside it, and your own page puts the 40px share icon beside your handle. While their stars import it says "stars arriving". A login GitHub doesn't know shows its handle and two initials, with no share. The tabs close the tile. |
| Tabs | `Tabs` in `apps/web/src/components/tabs.tsx` | A person's stars, taste and people, each a plain link. A 1.5px `muted` rule on top, names in Fredoka 24px (20px on phones), muted until current, and the current one in `foreground` on a 3px underline with `aria-current="page"`. Stars carries the count, said once on the page. A tab shows only once its route exists: `personTabs` in `person-tile.tsx` lists stars, taste and people. |
| Share | `ShareButton` in `apps/web/src/components/share-button.tsx` | A 44px `accent-soft` pill, the share icon and "share" (the icon alone on phones). It shares the page it sits on, `/@login` or `/topics/nextjs`, with the search on screen: the share sheet on a touch screen that has one, otherwise the clipboard, and then the label reads "link copied" with a check for 2 seconds, which a live region announces. |
| Scope switch | Base UI `Tabs` | Gallery only. The app moves between places instead. |
| Places | `SiteHeader` and `TabBar` in `apps/web/src/components/site-nav.tsx` | Three places, you, following and discover, each a plain link. A page lights its own place, and anyone else's stars light none. Desktop header: the wordmark, then following and discover in a white pill (`p-1`, each link 14px medium in `secondary-foreground` with `px-3.5 py-2`, the current one `accent-soft` and semibold), and on the right your 38px avatar inside a 2.5px `accent-strong` ring with a 3px gap, drawn only on your own page, or a 44px "sign in" with the GitHub mark for a visitor. The wordmark also goes home. No account menu. Phones: a white bar fixed along the bottom with a 1px `border` top edge and the safe area under it, three equal 52px tabs, each a 24px icon in a 30px slot over a `--text-tab` label in `muted-foreground`. The current tab turns `foreground` and semibold and its icon fills with `accent-soft` at a heavier stroke. You come first: your 22px avatar in a 2px ring, or a house and "home" for a visitor. A visitor keeps a 36px "sign in" in the phone header, except at home, where the butter tile asks. |
| Discover head | `DiscoverHead` in `apps/web/src/components/discover-head.tsx` | Artboards 08a, 08b and 08c. "discover" in Fredoka 40px (30px on phones), and beside it a white pill (`p-1`, `p-[3px]` on phones) with a link per segment, people, topics and trending, 15px medium `secondary-foreground` with `px-[18px] py-2` (14px, `px-3 py-[7px]` on phones, 12px from the heading so the three fit a 390px screen), the open one `primary` with `primary-foreground` and semibold. On the right sits the segment's field, a white 48px pill 380px wide (full width and 46px under the heading on phones). A segment's sections sit 20px apart (12px on phones). |
| People page | `apps/web/src/components/people-page.tsx` | `/people`, artboard 08a. The discover head with "github.com/anyone" and a `secondary` "go" as its field. Then the sorts on the left: "most like you" and "recently active" chips signed in, "latest star first" in 14px muted text for anyone else. On the right "into" in 14px muted text, the 4 topics the most people are into as 30px chips (the one that is on in `accent`, and pressing it again takes it off), and "any topic ⌄", a chip that opens a menu of every topic with how many people are into it, naming the topic when no chip shows it. Phones put the chips on their own row and scroll it sideways. Then a person card per person in the 4, 2, 1 column grid, and a `secondary` "show more". A topic nobody on the list is into gets an empty tile that keeps the chips above. |
| Topic page | `apps/web/src/components/topic-page.tsx`, `topic-tile.tsx`, `repo-list.tsx` | `/topics/nextjs`, artboard 09. The topic tile: its logo in a 64px slot (40px on phones) when it has one, the topic as the page's heading in Fredoka 40px (26px on phones), or for a best-of topic the search it answers, such as "awesome go" (`src/lib/best-of.ts`), wrapping at words, with its own repo ("vercel/next.js ↗", to GitHub) beside it, then "7,801 repos · starred by 1,768 people on stargrep" in 15px muted text, the people being the developers into the topic (phones: the two counts on two lines, without "on stargrep"), and share on the right (the 42px icon on phones). Under that, in 15px `secondary-foreground` at most 68 characters wide, GitHub's description of the topic with "from GitHub ↗" when GitHub curates it, and a line saying what the repos people here star most mainly are and their languages, when most of them share a few (`topicMix` in `src/lib/topic-intro.ts`). Under a 1.5px rule, "people into nextjs" and up to 6 pills, a 28px face and the handle on the page ground, each opening that person's stars, then "all in discover →"; phones scroll the row sideways and fade it at the edge. The 64px search tile ("search nextjs repos in plain words") searches as you type and docks above the tab bar on phones. Then "most starred by people here", the topic's own repo in its place among them: 12 rows with "show more" adding 36, each under a 1.5px rule with its place, the 36px icon slot, the name in Fredoka 18px with the owner, one line of summary, and "776 people · ★ 128k" on the right (phones fold "776 people" into the owner's line and give the summary two lines). "related" sits beside it in a 400px column, chips led by the topic's logo when it has one, and "all topics →". Under related, signed out, a white "monthly picks" tile: one line on what it is, "sign in with GitHub to get it" as the primary button, and "nothing is sent yet" in 13px muted text. Back from that sign-in, the tile says "monthly picks is on", that nothing is sent yet, and links to your page, whose switch says where it goes; signed in otherwise, it shows nothing. On phones it follows related. A search swaps the list for its answer: "searching…" with four placeholder rows or the last results, then "found 12" rows. Nothing found and a failed search get empty tiles, the failure with "try again" in the stars page's words. A row links the repo's page, and a plain click opens the repo panel through `?repo=`. Follow lives on a person's page, not here. |
| Trending page | `apps/web/src/components/trending-page.tsx`, `repo-list.tsx`, `topic-links-tile.tsx` | `/trending`. The discover head with a period switch as its field: a white pill of the same size holding "this week" and "this month", the open one `accent-soft` and semibold. Then the topic page's list, headed "trending this week" with its span ("Nov 30 to Dec 7") in 15px muted text (14px on phones), 12 rows with "show more" adding 36, "54 people" counting who starred the repo in the period. "topics this week" sits beside it in the 400px column as the topic page's related tile does. Before the first nightly run an empty tile says "nothing trending yet", and a failed load gets one with "try again". |
| Repo page | `apps/web/src/components/repo-page.tsx`, `repo-tile.tsx`, `alternatives-tile.tsx`, `compared-tile.tsx` | `/expressjs/express`, the "Repo pages" Paper page, artboards 1a, 1b, 2a and 2b. Discover is lit. The repo tile: the repo's icon in a 64px slot (44px on phones), its name in Fredoka 40px (28px on phones) with "expressjs/express on GitHub ↗" beside it (the address alone on phones), share on the right, then "★ 69.6k · starred by 776 people on stargrep · JavaScript · MIT · pushed Nov 2" in 15px muted text (phones drop "starred by", "on stargrep" and the push). Under it, indented to the name, the summary at most 720px wide in 17px (15px and its first two sentences on phones), then "people use it for" and up to 5 `accent-soft` pills, and under a 1.5px rule "starred by" with 5 person pills and "+771 more" in muted text; phones scroll both rows sideways. Below, a 780 to 400 split. "express alternatives" in Fredoka 24px (20px on phones) with "10 of 56" on the right, then rows under 1.5px `muted` rules: the place, the 36px icon, the name in Fredoka 20px with the owner and a language unlike the repo's, "560 people · ★ 35.7k" on the right (folded into the owner's line on phones), two lines of summary (three on phones), and the why line in 14px muted text, a claim in `accent-strong` semibold and a stale push behind a muted dot (phones show its first reason). Ten rows ship; desktop has a "show 10 more" text link and phones show five with a full-width `accent-soft` "show 5 more". Under 8 alternatives, a page-ground box with the unsure mascot says "few repos do what packer does" and links the topic page. The side column holds "compared with", the page's butter tile, a table of people, star both and ★ GitHub in fixed 72, 84 and 72px lanes, the repo first with "–" for star both and the rest linking their pages, then "topics" as chips with "{name} topic page →". A repo with no page gets an empty tile with "look on GitHub ↗" and "see all topics". |
| Topics page | `apps/web/src/components/topics-page.tsx` | `/topics`, artboards 08b and 08c. The discover head with "find a topic, such as nextjs or rust", which finds a topic by name as you type. Signed in, "in your stars" leads in a white tile: the heading in Fredoka 22px (19px over the pills on phones) and up to 6 pills of the topics your stars carry most, each a 24px round logo (none on phones), the name at 14px medium and how many of your stars carry it in muted text, opening the topic's page. Then "most ranked" in Fredoka 24px (19px on phones) and 8 topic tiles in the 4, 2, 1 column grid, with a `secondary` "show more" adding 8: each tile 24px round, the 40px icon slot, the name in Fredoka 20px and "1,768 people" at 13px muted under it. Phones make each a 20px-round row, the 36px slot, the name in Fredoka 18px and the count on the right. |
| Topic icon | `topicIcon` in `packages/api/src/topic-icons.ts`, `topicVisual` in `apps/web/src/lib/topic-visual.ts` | A topic's icon is its brand logo from Simple Icons when `packages/api/scripts/topic-logos.ts` names one, on a white plate in both themes, or on ink when the brand color is too pale for white, as JavaScript's yellow is. Otherwise it is its own repo's icon, when the project's own org owns that repo (react/react, withastro/astro), since a repo merely named like a topic, such as jenkinsci/docker, speaks for no one. Otherwise it has none. The icon slot then shows a monogram, the initials of the topic's first two words or its first two letters ("ml" for machine-learning). The page heading and the related chips show nothing in its place. The topic's card puts the logo on the butter tile's plate in place of the mascot, and keeps the mascot when the topic has no logo. |
| Landing | `Landing` in `apps/web/src/components/landing.tsx` | Signed-out `/`, artboards 02a and 02b. The headline in Fredoka 56px (34px on phones), the username field, the faces, the join tile beside them on desktop and under them on phones, then the example tile across the page. Nothing else: no search box, no example chips. |
| Username field | `LoginField` in `apps/web/src/components/login-field.tsx` | A white pill, 60px tall and at most 600px wide (52px on phones), "github.com/" in `muted-foreground` before the field, its placeholder at 60% of that, and a 44px "go" (40px on phones). It works as a plain form before the page hydrates. |
| Faces | `Faces` in `apps/web/src/components/landing.tsx` | Under the username field: "or look at someone", then white pills with a 30px avatar, the handle in 15px semibold and one of the topics most of that person's stars carry in muted 14px, and "more in discover →". Phones show four in two equal columns and leave out the link, which the tab bar's discover carries. |
| Join tile | `JoinTile` in `apps/web/src/components/landing.tsx` | The landing's one butter tile. Desktop: 400px wide, "get your own page" in Fredoka 34px, what an account gets in three lines, "sign in with GitHub", and the mascot on its 104px plate top right. Phones: one row, the heading at 22px over "your stars, your taste, people you follow", and "sign in". |
| Example tile | `ExampleTile` in `apps/web/src/components/landing.tsx` | One search framed as a person's: the avatar (48px, 32px on phones), "for example, in @login's 3,136 stars", the query in Fredoka 26px (22px on phones) with "found 9!", and an `accent-soft` "open @login's page →" pill. On desktop the first four repos follow on lilac boxes, each the 36px icon slot, the name, and the reason with the query's words marked. The whole tile is one link to that search, ringed as a whole on focus. Phones show the person and the query only. |
| View toggle | Base UI `ToggleGroup` | Two icon toggles, tiles and list, `aria-label` on each. The `stargrep-view` cookie stores the choice for signed-in and signed-out visitors. `?view=` overrides it for a shared link and the first server paint. |
| Deep search | Base UI `Switch` | Gallery only. The app does not rerank results. |
| Account row | `Tile` variant `quiet` in `apps/web/src/components/account-row.tsx` | The end of your own page. "ONLY YOU SEE THIS", then "people you follow →" and "import follows from GitHub" in `accent-strong`, and a white "sign out" pill on the right. Under a 1.5px `muted` rule, the monthly picks switch: "monthly picks" in 16px medium ink and, after it, one 13px muted line saying it is a monthly email of what developers starred, where it would go (the address GitHub gave, shortened to "stefano@…com"), or that GitHub gave no address it can send to, and that nothing is sent yet. On phones it stacks into rows split by 1.5px `muted` lines, each 16px medium ink with a muted arrow, the switch on the right of its row and sign out last. The following page's "busiest this week" tile repeats the switch at its foot ("monthly picks by email", what your people starred) only while it is off. |
| Footer | `Frame` in `apps/web/src/components/page.tsx` | "made by @stefanofa" on the left, then 14px links in `accent-strong`: "source ★ 1.2k" with Stargrep's own GitHub stars from 10 up, "api and mcp", privacy, terms. Topics live in discover. |
| Result tile | Custom `ResultItem` in `results.tsx` | The icon slot left of the repo name, an `h3` link, with "owner · language" under it, the reason line with `<mark>`, clamped to four lines with an ellipsis (three in the wide hero tile, whose text is larger, so its row is no taller than a full small tile), then the footer: stars (Fredoka), starred date, alive dot and text, optional network fields in the gallery. In search results, a repo not read yet shows its GitHub description under a "not read yet" chip. A repo whose facts have not arrived yet, with no stars and no push date, shows "reading…" and skeleton text instead of "no pushes yet", and fills in place when they land. |
| Result row (list view) | `ResultItem` with `--radius-md` | The same data in one row. The reason line is clamped to two lines. The icon slot has its own lane, so text starts at the same x in every row, and alive, stars and starred date have fixed lanes. |
| Repo icon slot | Custom | 44px in tiles, 36px in rows and the panel's similar rows, 56px in the repo detail panel, a squircle with `--radius-sm` and a 1.5px `border` edge. One policy function in `apps/web/src/lib/repo-visual.ts` picks what fills it: the repo's own icon on its plate, then the owner's GitHub avatar, for orgs and people alike, then a monogram of two lowercase owner letters in Fredoka on #DCD0FF as the last fallback. In tiles and the panel the slot aligns to the top of the repo name. An image under 64px is never upscaled; it sits at its own size, at most 24px, on a `muted` tile. An image that fails shows the monogram. |
| Matched words | `<mark>` | Styled as `accent-strong`, weight 600, no background. Screen readers and agents get the same spans. |
| Network avatars | Base UI `Avatar`, stacked with -6px overlap | Gallery only. Network is planned. At most four, then "N you follow". `Tooltip` on hover lists handles. Never "friends". |
| Alive | Text with an 8px dot | `success` dot for pushed in the last 30 days, `muted-foreground` dot after that. Archived and deprecated get a label instead. |
| Repo detail panel | Base UI `Dialog`, side right, 520px | Opens on tile click, with its own URL (`?repo=ratatui/ratatui`). Escape closes it. The header puts the repo icon slot left of the name. The app shows the full summary, star count, activity, license, and "open on GitHub". Under the star count and its facts, "also starred by" lists up to six listed people who star the repo, each a 32px avatar and the handle in a link to their stars, then "+N more" in muted text. It fades in once the answer lands and is left out when no one listed stars the repo. Under the summary, "topics" lists the repo's GitHub topics, a chip that opens the topic's page for each one that has a page and plain text for the rest. Under the link to GitHub, two rows of nearby repos load once the panel opens: "also in @login's stars" ("also in your stars" on your own page) and "more like this". Each row lists up to five repos with the 36px icon slot, the name in Fredoka and one line of summary or description, and pulses three placeholder lines while it loads. A row with nothing in it is left out. A repo there opens in the same panel, which scrolls back to its top. Collection and network actions in mockups are planned. |
| Search tile strip | Custom, inside the search tile | The answer ("found 6!", Fredoka 20px, 18px on phones), then the filter chips, with sort and the view toggle on the right, 64px tall on desktop. Browsing says nothing there: no pipeline status, since visitors read it as trouble. A failure says so with "try again". A 3px rail along the tile's bottom edge shows real progress: stars imported on the first sync, then stars read. The rail is a `progressbar` with the counts as its value text, and the answer is the one live region, which stays in the page while empty, so screen readers hear each new answer. On phones the strip sits above the results, 16px under the person; the answer and chips scroll sideways and fade under the sort and view controls, which stay put, and the rail runs along the docked field's top edge, inset 24px. |
| Sort | Base UI `Menu` | Recently starred, most stars, recently pushed, and best match while searching. |
| Buttons | Custom `Button` | `primary` (ink), `secondary` (accent-soft), `ghost` (white pill). Heights 36 and 44. Always `--radius-full`. |
| Skeleton | skullet | skullet measures the real card with a sample repo and draws one bar per text line, so a placeholder is the size of the card that replaces it. The bars pulse between `muted` and `accent-soft` and hold still under reduced motion. |
| Language bar | Custom, divs in a flex row | Segments in ink, `accent`, `highlight`, then `muted` for the rest. A text legend under it, so color is never the only carrier. |
| Starred-by-week grid | Custom, a CSS grid | 52 columns by 7 rows. A day with no stars is `muted`, then four steps by its share of the busiest day: `accent` at 40%, `accent` at 65%, `accent`, `accent-strong`, and ink for the busiest day itself. The two light steps match the taste artboards and stay apart from `muted` in dark mode, where `accent-soft` did not. `role="img"` with a text summary, and the counts available as a hidden table. The taste page draws the same steps with a link per day. |
| Charts | `useMarks`, `ChartTip` and `AxisTicks` in `packages/ui/src/components/chart.tsx` | Plain elements, no chart library. A chart's marks are one tab stop: arrow keys move between them, Home and End jump to the ends. The mark under the pointer or the focus is active, and `ChartTip` describes it in a pill in the inverse of the page's colors, 13px semibold, with where the mark leads in the opposite theme's `accent-strong`, beside the mark along the plot's top. The mark's accessible name says the same, so the tip is hidden from screen readers. Each mark's hit area is its whole column. Axis labels are 13px `muted-foreground`, at the place they name, and the ones near an end line up with it. |
| People tab | `apps/web/src/components/people-tab.tsx` | `/@login/people`, artboard 05. The person tile with people the current tab, then "stars like yours" (someone else's: "stars like @login's") in Fredoka 28px (24px on phones) with "most alike first" beside it, and on the right "into" with any and the login's top 3 topics as 30px chips; phones put the chips under the heading. Up to 12 person cards in the 4, 2, 1 column grid. An empty answer says nobody shares a star yet and links to everyone, or, on a topic, to pick another. |
| Person card | `PersonCard` in `apps/web/src/components/person-card.tsx` | A 56px avatar, the handle in Fredoka 22px, "last starred Aug 2" or "you follow · starred today" at 13px muted, the shared count in Fredoka 26px with "stars in common" at 14px `secondary-foreground`, then a 1.5px `muted` rule and "mostly" with the person's top 3 topics as 13px `accent-soft` pills. Padding 24px, 22px on the right and bottom. The whole card opens their stars, and the handle turns `accent-strong` on hover. No follow button: follow lives on the person's page. |
| Same question in | `SameQuestion` in `apps/web/src/components/same-question.tsx` | Under a search's answer on a person's stars, artboards 03a and 06a. A `quiet` tile, "same question in" at 14px muted, then up to 4 white pills: a 28px face, the handle at 14px semibold, and "you follow", "41 in common" on your own page, or "mostly llm" elsewhere, which phones leave out. Each pill asks that person the same words. |
| Taste page | `apps/web/src/components/taste-page.tsx` | `/@login/taste`, artboards 04a and 04b. The person tile with taste the current tab and share (follow stays on the stars tab for now), then stars per month beside the butter tile (the butter tile first below 1024px), the year grid with the busiest week beside it, and languages, topics and "stars like yours" in three columns, the last ending in "all in the people tab →". Stars per month: 24 bars on wide screens and 12 on phones, at most 22px wide, flush with the plot's edges, the busiest month `accent-strong`, the current one ink and called "so far", the rest `accent`, heights at 88% of the plot for the busiest so the tip has room. "see all" shows every month since the first star, in thinner bars. While a bar is active the others fade to 45%. The butter tile: the last year's count at 88px (60px on phones), then on GitHub, archived (a link to `?archived=true`) and unstarred this year, split by ink at 14%. Languages: the first five as bars against the first, in ink, `accent`, butter, then `accent`; phones stack the first three in one bar with "other". Topic chips are 14px with a muted count and open the stars on that topic. Someone else's page says "their year" and "languages they star". |
| Mark | Custom React component, inline SVG | `<Pip pose="idle" size={…} />`. See below. `aria-hidden`. |

## The mascot

The mark is a five-point star in `highlight` with a `highlight-edge` outline and two eyes. Its working name, Pip, collides with Python's package manager in a developer product, so copy never names it until the name is settled.

The star is ours. The eyes, the poses and the idle motion come from [Blobatar](https://github.com/Alain00/blobatar), which has no star silhouette. `packages/ui/scripts/bake-pip.ts` gives the star its own face, a circle inside the drawn star, and fits the eyes to it with Blobatar's `faceFit` and `superellipse`. Blobatar keeps those two private, so they are vendored from 2.7.0 in `packages/ui/scripts/blobatar-face.ts` with its MIT license. The bake writes the eyes, the idle timings from the public `idleSeeds` and each pose's CSS variables to `packages/ui/src/mark/pip.gen.ts`. Blobatar's `motion.css` animates markup that follows its class contract (`mo-root`, `mo-breathe`, `mo-bob`, `mo-eyes`, `mo-eye`). A pose changes only CSS variables on the root, so the stylesheet morphs between poses and the page ships no Blobatar JavaScript. Blobatar is pinned to one exact version. `packages/ui/test/pip.test.tsx` fails if an upgrade changes the mark, `pip-geometry.test.ts` keeps every eye inside the star in every pose, and `motion-contract.test.tsx` fails if `motion.css` stops styling a class or variable Pip uses.

- **One pose per state.** Idle while browsing and on results. Happy while stars import. Thinking while they are read, and while a search waits on the server. Surprised for a moment when results by meaning land. Unsure when nothing matches yet but reading continues. Sad when nothing matches at all. Scared when a sync or search fails.
- **Where it appears.** The header, beside the wordmark: 40px on desktop beside the 36px wordmark, 30px on phones beside a 26px one. The empty tiles and the landing tile. Never on a list row or a result tile.
- **Motion:** it breathes, bobs, blinks and glances, with timings drawn from its seed. `prefers-reduced-motion` stops all of it and keeps the pose.

## Voice

Lowercase, short, friendly, a little cheeky. Only in strings that must exist.

| Moment | String |
|---|---|
| Results count | found 5! |
| Network | 4 you follow |
| Empty | nothing matches that |
| Hidden by filters | 12 stars hidden by starred in 2019 · remove that filter |
| Widen scope | search everyone instead |
| Syncing | syncing · 1,204 of 2,431 · about 20 seconds left |
| Unknown user | no GitHub user called junodevv · did you mean junodev? |
| Rate limited | GitHub needs a breather. try again in 2 minutes |
| Unclaimed profile | is this you? · sign in to claim |
| Landing | search anyone's starred GitHub repos in plain words |
| Buttons and links | sign in with GitHub · try again · show more · sign out |

Every string stargrep writes on screen is lowercase, button and link labels included, and so is the first word of a sentence. Proper nouns keep their case: Rust, TypeScript, GitHub. The product name is always lowercase. Repo names and descriptions come from GitHub and keep their own case.

## Motion

- Library tiles enter with opacity and a 4px rise, 200ms, ease-out, when they first appear.
- Search results do not replay an entrance per query. While the next answer is pending the previous results stay, and a result new to the set fades in over 150ms with no stagger. Tiles already on screen never move.
- A navigation that waits on the server for more than 300ms shows a 3px rail along the top of the page, `accent` running over `accent-soft`, until the next page paints. Under reduced motion the rail fills instead of running.
- Loading frames have the final layout: an avatar-sized placeholder in the header, the strip with its controls, and the count, languages and month tiles at their final size, so a reload moves nothing.
- The repo panel slides in from the right in 220ms over a 160ms scrim fade.
- Toggles and tabs: 120ms color change, no movement.
- `prefers-reduced-motion` removes all movement. Library tiles and the repo panel keep their opacity fades. A search result appears at once with no fade, because results change on every query and a fade each time is the motion the setting asks to drop.

## For developers and agents

These rules keep one structure for people, crawlers, and agents.

- **Everything lives in the URL.** The login, query, language, the archived filter (`?archived=true`), sort, view, and open repo: `/junodev?q=rust+library+for+terminal+dashboards&lang=Rust&sort=starred&view=tiles&repo=ratatui/ratatui`. Agents and shared links land on the exact state.
- **Results are an ordered list.** Use `<ol>` of `<article>`, each with an `h3` repo link, the reason in a `p` with `<mark>`, and the meta in a `dl`. The tile and list views change CSS only, not markup.
- **The UI derives presentation from the API.** `packages/api/src/contract.ts` defines wire fields. The web app derives its tiles and rows from those fields. The MCP tool is named `search`.
- **Color never carries meaning alone.** Archived, deprecated, and alive always have a text label.
- **Focus is always visible.** A 2px `ring` outline with a 2px offset on every focusable element. In light mode the ring is `accent-strong`, since `accent` falls under 3:1 on white, lilac and butter. On the butter tile it is light-mode `accent-strong` in both themes.

## Mockup inventory

These are design references, not a list of shipped routes. Network, profiles with taste cards, collections, and discovery pages are planned. PNGs are in `design/renders/stargrep/`.

| Artboard | What it shows |
|---|---|
| 01 Landing | Signed out. One heading, the github.com/ username input, the mascot, three real example searches |
| 02 Search · tiles | The hero search in tiles view |
| 03 Search · list | The same results in list view |
| 04 Search · dark | Tiles view in dark mode |
| 05 Library | The viewer's stars with no query, grouped by month, language filter, sort |
| 06 Network search | Scope Network, "auth library for next.js", faces first |
| 07 Repo detail panel | ratatui in the right-side panel over search |
| 08 Profile · claimed | @junodev seen by a signed-in visitor |
| 09 Profile · unclaimed | @mira-lab, built from public data, with the claim tile |
| 10 Collection | "my rust tui stack", notes first |
| 11 Best X page | "best rust tui libraries", ranked |
| 12 Taste card · OG 1200×630 | The link preview image |
| 13 Taste card · story 1080×1920 | The vertical share card |
| 14 State · empty | No results, with the filter that hid them |
| 15 State · loading | Skeleton tiles in the final grid |
| 16 State · syncing | First visit, partial results while stars sync |
| 17 State · error | Unknown username and GitHub rate limit |
| 18 Mobile · search 390×844 | Thumb-reachable input at the bottom |
| 19 Mobile · profile 390×844 | The profile on a phone |

## Open items

- **The mascot's name.** "Pip" collides with Python's pip, so copy avoids naming it for now.
- **Invented numbers in the mocks.** Follower counts, collection counts on the "best X" page, weekly star counts, the "212 more in Everyone" count, and some star counts (fzf, uv) are placeholders. The repos, owners, and descriptions are real.
- **The view toggle default.** Tiles are the default when neither the URL nor the view cookie chooses a view.
- **A dark mode Paper pass.** Only artboard 04 is in dark mode. The dark tokens above cover every component, but the profile and taste cards have not been checked in dark mode.
