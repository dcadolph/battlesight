# Authoring guide

How to curate phase replays, war narratives, and territory snapshots.
This is the path from "catalog stub" to "cinematic-grade content."

## Index

- [Phase replays](#phase-replays)
- [Curated scenes](#curated-scenes)
- [War narratives](#war-narratives)
- [Territory snapshots](#territory-snapshots)
- [Faction colors](#faction-colors)
- [Quality tiers](#quality-tiers)
- [Workflow tips](#workflow-tips)

## Phase replays

A phase replay is a JSON entry in `data/phases.json` keyed by battle
slug. Each entry contains 4-10 phases. Each phase is one scene of the
battle with unit positions, movements, narration, and an optional
chapter card timestamp.

### Minimal example

```json
{
  "battle-of-france-1940": {
    "title": "Battle of France: The Sickle Cut",
    "intro": "Six weeks, three Army Groups, the fall of the Third Republic.",
    "factionA": "Allies (France, UK, Belgium, Netherlands)",
    "factionB": "Nazi Germany",
    "aggressor": "b",
    "phases": [
      {
        "index": 0,
        "title": "Dyle Plan deployment",
        "timeMarker": "10 May 1940",
        "narration": "The BEF and the French First Army wheel north into Belgium...",
        "durationMs": 6500,
        "units": [
          { "label": "BEF", "faction": "a", "unitType": "infantry", "x": 32, "y": 24 },
          { "label": "1st Army", "faction": "a", "unitType": "infantry", "x": 28, "y": 36 }
        ],
        "movements": [
          { "faction": "b", "fromX": 5, "fromY": 8, "toX": 30, "toY": 20, "kind": "advance" }
        ]
      }
    ]
  }
}
```

### Replay fields

| Field&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | string | yes | Headline shown in the top bar and chapter card. |
| `intro`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | string | yes | One-line elevator pitch shown on hover. |
| `factionA`&nbsp;&nbsp;&nbsp;&nbsp; | string | yes | Display name of side A (e.g. "Allies"). |
| `factionB`&nbsp;&nbsp;&nbsp;&nbsp; | string | yes | Display name of side B. |
| `factionC`&nbsp;&nbsp;&nbsp;&nbsp; | string | no | Optional third belligerent. |
| `aggressor`&nbsp;&nbsp;&nbsp; | `'a' \| 'b' \| 'c'` | no | Which side opened hostilities. Used for legacy color swap. |
| `factionAColorKey`&nbsp;&nbsp; | ColorKey | no | Explicit palette override for side A. See [faction-palette.md](#faction-colors). |
| `factionBColorKey`&nbsp;&nbsp; | ColorKey | no | Explicit palette override for side B. |
| `aspectRatio`&nbsp;&nbsp; | number | no | Tactical map width:height. Default `1.6`. |
| `extentLngDeg` / `extentLatDeg`&nbsp;&nbsp; | number | no | Globe view geographic extent in degrees. Default 3°. |
| `phases`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Phase[] | yes | 4-10 phases. |
| `schematic`&nbsp;&nbsp;&nbsp; | boolean | no | Auto-generated flag. Set `true` only for importer-built replays. |

### Phase fields

| Field&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Type | Meaning |
| --- | --- | --- |
| `index`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | int | 0-based phase index. |
| `title`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | string | Chapter card headline. |
| `narration`&nbsp;&nbsp;&nbsp; | string | Side-panel prose for this phase. 1-3 sentences. |
| `timeMarker`&nbsp;&nbsp; | string | Date or time period chip ("10 May 1940"). |
| `durationMs`&nbsp;&nbsp; | int | Phase dwell in ms. Default 5500. |
| `units`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Unit[] | Static unit positions at this phase. |
| `movements`&nbsp;&nbsp;&nbsp; | Movement[] | Animated arrows fired during this phase. |
| `terrain`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Terrain[] | Optional terrain shapes (rivers, hills, forts). |
| `annotations`&nbsp;&nbsp; | Annotation[] | Free-floating text labels. |
| `focus`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | FocusRect | Optional camera zoom on tactical map. |
| `cameraLat` / `cameraLng` / `cameraAltitude` / `cameraTweenMs`&nbsp;&nbsp; | number | Optional camera choreography on globe. |
| `controlRegions`&nbsp;&nbsp; | ControlRegion[] | Per-phase territorial polygons (for territory flips inside one battle). |

### Movement kinds

| Kind&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Visual treatment |
| --- | --- |
| `advance`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Default. Solid sweep with march flow. |
| `charge`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Thicker stroke, faster trace, brighter impact. |
| `flank`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Heavily curved arc. |
| `retreat` / `withdrawal`&nbsp;&nbsp; | Dashed stroke, slower somber march. |
| `rout`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Dashed broken stroke, fastest dimmer march. |

## Curated scenes

A curated scene is a battle drawn on its real ground, with every placement read from a
source. It lives in its own folder, `data/scenes/<battle id>/`, as two files. `scene.json`
holds the ground, the sides, and the chapters. `rows.json` is the battle's source table: one
row per thing a source says about a piece and where. Clips, the audio manifest
(`audio.json`), and period ground are fetched by the browser, so they live in
`web/public/scenes/<battle id>/`.

In a period ground file, a line in the `stream63` layer draws as water, unless its `KIND` is `donga`.
That is a dry gully cut by the rains: a dark cut with shaded banks and no blue, about 42 m wide.

The server serves a scene at `GET /api/battles/{id}/scene` and answers 404 for a battle
without one. It reloads the folder within a second of a save, as it does `phases.json`. A
scene file with a misspelled field is refused, and the last good scene stays served.

Times are milliseconds from the start of a chapter. Places are `[lat, lon]`. Facing is
degrees, 0 east and 90 north. Lengths are meters. The Go types in
`internal/battles/scene.go` and the web types in `web/src/components/replay/scene/types.ts`
spell out every field.

A piece moves between its keys by the ease named on the key it arrives at. `inout`, the
default, is the studies' quadratic ease: `2u²` for the first half and `1 - 2(1 - u)²` for the
second. Place, facing, length, and depth all take the same eased share, and facing is blended
straight across from one number to the other, never the short way round, so a turn from 350 to
10 sweeps through 180. Write 370 to turn the short way.

| Ease     | How the piece arrives                                                                                                                                 |
|----------|-------------------------------------------------------------------------------------------------------------------------------------------------------|
| `inout`  | Eased in and out, as above.                                                                                                                           |
| `march`  | Share `u(0.4 + 0.6 min(1, dt / 800))`, `dt` ms since the last key: it steps off slow and is at full pace from 800 ms. A march leg is at least 800 ms. |
| `stop`   | Holds its place. Its front squashes by 16 percent of its depth in 100 ms, then springs back by 520 ms. A stop leg is at least 520 ms.                 |
| `linear` | At one steady pace from the last key.                                                                                                                 |

A key's path may bend. A `via` is the control point of a quadratic curve from the last key: the
path bends toward it and does not pass through it, and the piece faces along the curve, not by
the blend above. A `pivot` turns the piece about that point by its change of facing, with any
ease, as a line wheels. A key has a via or a pivot, never both, and a pivot key's own place
must lie within 1 m of where the turn puts it.

Key `len` and `depth` are before salvo losses. Each salvo that strikes a piece takes 4 percent
of its frontage and 5 percent of its depth, an engine constant.

The meter frame is the studies' own: 111,132 m to a degree of latitude, and 111,320 m times the
cosine of the frame's latitude to a degree of longitude.

States may overlap, and they combine in one order: `fight` adds its fire to whatever else
holds, `broken` overrides `waver` (the fray goes full and the sway freezes), and `surrendered`
overrides all. Only a `waver` takes `ramp`, `sway`, and `stragglers`. Its `sway` rocks the line
by `weight × sway × sin(3πt / 1000)` degrees, `t` in chapter time, a 667 ms period, and stops at
a break. The rear frays up to `0.55 × min(depth, len / 4)` meters, so a line frays by its depth
and a narrow column only a few meters. `stragglers` sheds men to the rear while it holds. Only a `broken` state takes
`shards`: the body splits into that many pieces, drawn from the keyed rectangle, so moving a key
moves them. Without `shards` a broken body frays and fades whole. Only a `fight` takes `firing`, the
part of the front that fires, as two shares from -0.5 at the line's right end to 0.5 at its left, for a
line whose other part cannot see its target. A `fight` with `both` fires from its rear as well as its
front, for people who stand back to back, and it takes no `firing`. A state may cite a `row` or a
`ruling` for why it holds, as Stannard's fight through Pickett's retreat does.

A piece of kind `mass` is a body with no ranks, for an army that fought in a loose crowd: a deep
shape with an uneven front that changes slowly as it moves, and a grain of people that runs the way it
goes. It gives its `strength` in people, and each key's `len` times `depth` must come within 5
percent of 15 square meters a person where it sits and waits, or 50 where it comes on or is held.
Both figures are the engine's, not a source's. Every mass that shows at one moment uses the same one,
so two bodies compare by eye. Two that touch keep a strip of ground between them. `soft` fades its
edge where its place comes only from words. Its name sits inside when it fits and behind it when it
does not. It takes no `sway`, `shards`, or `firing`. Only a mass takes a `pinned` state, which holds
it under fire over `ramp` ms, 1,200 if it gives none: the front third breaks into lobes that lift and
sink in turn, and the rest stays as it was. It never forms a line.

A mass's key may give `loose`, from 0 to 1, for how far it has come apart, and it eases from key to
key. At 0 it is one close body. By 0.6 the body has frayed away from the side it faces, in uneven
tongues and in from its ends, and at 1 its people are spread over the ground in a loose crowd,
thickest in the middle. They move about, go round whoever of the other side still stands among them,
and turn on them, and they close in as those go. A loose mass thins out rather than fades. Give the
fray from 0 to 0.6 at least 2.5 seconds, or it reads as a switch.

A piece of kind `ribbon` is a body that fights shoulder to shoulder and whose front bends. Every key
gives its `front` as seven points, each `[along, ahead]` in meters from the key's own place: along from
its right end to its left as it faces, and ahead the way it faces. It gives seven `depths` too, how deep
the body is behind each point. So a key's place and facing move the whole plan, and its points bend it. A
smooth curve runs through the points, the far edge stands straight back from it, and all of it eases
from key to key as the place does. `len` is the span of the points and `depth` the greatest depth. A body
too thin to see on a wide view is thickened at the back, so its front never leaves its place.

Its `grain` is what it shows inside its edge. `files` is a close body, in three lines of companies
with gaps once the camera is near. `companies` is a row of companies in two tones, the second its
side's `second` color, and on a wide view it draws thinner than a close body does. `parts` is a solid
body in three parts. A key of a body of files or companies may give a `gap`, the ground open between
its companies side by side, from 0.1 to 0.8 of a company and its room. It eases from key to key, so a
body that shortens its front as its gap falls closes up with each company as wide as it was. With no
`gap` they stand close, at 0.3 for files and 0.13 for companies. A side may give its ribbons an
`edge`, a `light`, and a `second` color, each `#rrggbb`, or they are shades of its `color`.

A light line runs along the side a ribbon meets the enemy with. A key's `faces` names it: `front`, the
default, `left`, or `right`. To turn a column onto its long side, write a key with the new side and
nothing else changed, at least 1.5 seconds after the last. The line goes out on the old side and comes
up on the new over that time, and the next key steps the body off. The body keeps its shape and its
facing, so its points still run as they did. In a `fight` its faced side trembles, and only back from its
line. No two enemy fronts may cross at any moment, in a fight or out of one. Two that fight share one
line, so give both the same points along it and leave them a meter or two apart.

On a phone, where a bent body's name must move between a far view and a near one, end its `named` window
before the camera goes and start another after, so the name comes up in its new place.

A ribbon of `files` may break. Each of its `breaks` gives `from` and `to`, the `part` of its front that goes
as two shares from its right end, 0, to its left, 1, and a `row` or a `ruling`. Over that time the straight
lines there end in small blocks that turn to face outward, the edge first, and the edge itself goes rough.
Once broken it stays so, and it stays one body however near the camera comes. How many blocks show is ours.

A chapter may close one `ring`. It has an `id`, the window `come` in which the bodies bend into it, and
`keys` that give the oval of its middle: a place, `face` as the way its height runs, `len` as its width and
`depth` as its height. `middle` names the ribbon of files inside. `arcs` name the enemy bodies round it, each
a ribbon or a bar of `troops`, with `from`, the angle in degrees counterclockwise from the ring's right end
where it starts. It runs to where the next one starts. Every body stays the piece it was, with its name, its
pattern, and its states, and a seam of 3 px stays open between one and the next. From the end of `come` only
the ring's keys move them, so give none of them a later key. As the ring draws in, the blocks inside a
broken middle pack closer. With no room beside the ring, as on a phone, a body on its side is named under its
lower end. Give the middle `thins`, a window, and what is left of it goes from its edge
inward while the arcs stand where they are.

A ring may leak. Each of its `leaks` names a `seam` by the arc that starts at it, counted from 0, with
`from`, `ms`, and `reach`, how far in meters past the bodies round it the men show. A thin file of small
marks in the middle's color runs out there, stays bright until it is well clear, and then fades. The seam
stands wider while it does. Give `ms` six seconds or more, since a viewer misses a short one. Each needs a `row` that says men got out. How many show, and through which seams, is ours, so say so
in the chapter's `note`.

A piece of kind `horse` with a `look` of `troops` is a body of horse that fights hand to hand. It draws as a
bar in its side's colors with a light zigzag of wedges along it, whose points lie at its front and show the
way it rides. As the camera comes near there are more of them, up to one for each troop of 16 m. How many
there are is ours. It takes its side's `edge` and `light`, is lit and leaves a wake as any body does, and in a `fight` its
front trembles back from its line. It gives no smoke and no musket fire, and it only fights, breaks, or
surrenders. Without a `look`, a body of horse draws as it always has.

A `look` of `riders` is a body of horse that keeps no order. It draws as 30 to 40 loose riders on a soft pale
patch, each drifting about its own place and changing places with a neighbor now and then. The nearer the
camera, the wider apart they stand. In a `fight` the front ones ride out ahead, up to 60 m, and come back, so
leave it at least that much room from the body it fights. Far off, its ground is kept deep enough for them.
How many show is ours. The rest is as for `troops`.

A piece of kind `foot` with a `look` of `skirmishers` is light troops in the open. It draws as a thin uneven
row of dots on a soft tint of its side's color, with more of them up close. In a `fight` each steps out,
throws, and steps back, and up close what is thrown shows as short pale streaks that cross to the nearest
enemy ahead within 220 m. How many show and how often they throw are ours. The rest is as for `troops`.

A `sized` of `class` says no row gives a piece's frontage, and `row` that one does. `figure` is one
person: the piece draws as one figure, twice the size of a person in a loose mass, going the way it
faces. The figure keeps its size on the screen, so it can be seen and followed on a wide view. Only a
piece of kind `foot`, `horse`, or `staff` takes it. Use it for a person the voice follows, or for a few
who stand for many, and say in the chapter's `note` that one figure is not one person.

A mass with `symbol` set is a sign on a far view's map, where an army at its true size would be a few
pixels. Its size is ours, so it has no `strength`. It stands only on a region's or a continent's ground,
and never while a mass sized by its people shows.

A mass with `figures` set, from 3 to 20, is a few people seen far off, and draws that many one by one
in a loose group. The number and the room they stand in are ours, so it has no `strength`, no `soft`
edge, and is no `symbol`. However far the camera stands, the group is at least 44 px wide.

A `burning` state sets a kit vehicle, ship, or work afire: flames flicker on it, sized to its
picture, with a glow about them, catching over 700 ms and dying down over 700 ms before a window
that ends inside the chapter. It draws over any smoke, so a smoke effect laid from the piece
reads as the fire's own. Only armor, craft, warships, and strongpoints burn. It adds to the other
states, as a struck landing craft burns while it lies `broken`.

Either side breaks, surrenders, and rallies the same way, in its own colors, and a broken body
hides its unit name. A body rallies when its `broken` window ends before the chapter does: the
fray clears over the last 2 s, and at the window's end the front flashes white and fades over
900 ms. A break that runs to the chapter's end never rallies, so a routed body that leaves the
field keeps its break to `endMs` and fades out by `alpha`. A break that hands straight to a
`waver` with `stragglers` reads as men streaming back: the body keeps its shape and its name, and
sheds stragglers to its rear as it goes. It rallies where that waver ends, not where the break
does. The Line Breaks breaks the Eleventh Corps north of the town this way, streams it through
the streets, and rallies it on Cemetery Hill.

A unit's name, shown inside its `named` windows, sits behind its body and keeps off every
other body. It also keeps off its own body when a spot one or two lines up or down is free, and
lies on its own body only when none is.

| Field                 | How it fades                                                                                       |
|-----------------------|----------------------------------------------------------------------------------------------------|
| `named`               | Over 500 ms each way inside the window, or `[from, to, in, out]` sets both fades.                  |
|                       | A window that runs to the chapter's end holds on the last frame.                                   |
| `waver` with `ramp`   | The weight `min(1, (t - from) / ramp)` comes in after `from` and goes out over as long after `to`. |
| `broken`, no `shards` | The body frays and fades out inside its last 2 s.                                                  |
| `labels`              | A mark or fixture label fades in and out inside each window.                                       |

A piece with `wake` trails a wake, in its side's color, from its first key to its body. A
ribbon's wake starts once its rear has left the place it stood on, and fades with it.

A wake runs straight. A foot body, a horse, or a ribbon that rides round a corner takes a `trail` instead,
`{ "from": 33900, "to": 53400, "ms": 17000 }`: a band in its side's second tone along the way it walked from
`from` to `to`, with every turn it took. Each place along it fades over `ms` once the body has passed, and
what is left goes in the 4 s after `to`. It is as wide as the body on its shorter side. It is worked out from
the piece's keys, so it needs no source of its own, but a way no source gives still needs a ruling on each key.

A mark's `at` is the cited place of the event, where its symbol rests, and `t` is when the event
happens. A mark may name a `piece`: its label then rides above that piece while it shows, and
the symbol stays at `at`. A `post` about a person who rides a piece carries his badge with the piece
too, so a commander moves with it. `labels` holds the windows when a mark's or a fixture's label
shows. A fixture label with no windows always shows. A mark about a `person` carries a badge that
opens the person's page, from `t` to the chapter's end. With `"badgeEnds": true` the badge fades out
with the label's last window instead, so a fall told early does not leave a lone badge on the ground
for the rest of the chapter. A `fell` or `highwater` symbol stands to the chapter's end too. One with
`labels` windows and no `label` goes out with the last window.

A mark's label keeps off the units while it can and else lies on one. `"labelClear": true` keeps it off
for good: it takes a line to the nearest clear spot, and hides while there is none.

A `dot` marks a town or a person's place on a view too wide for a body. It is a plain dot in the color of
its `side`, the size of a reached town's on a march route. It comes in once at `t` and holds still. It
stands as a `fell` symbol does, and no name covers it. S13 holds the side in the checker.

```json
{ "id": "canusium", "kind": "dot", "side": "r", "at": [41.2196, 16.0675], "t": 119600, "row": "g-canusium" }
```

A foot or horse body takes `lit`, the windows when its whole edge draws bright, `[[62800, 66600]]`:
it brightens over a second and settles back over the last. Light the bodies the words pick out from
others on the same side, for as long as they speak of them, and leave the others as they are. A body
that dims reads as leaving. No body is lit for under two seconds.

A chapter's `groups` give one name to several bodies: `{ "id": "longstreet", "name": "Longstreet's men",
"pieces": ["mclaws", "hood"], "named": [[109400, 115864]] }`. The name stands beside the box around
them at full strength, however faint the bodies are drawn, so a pair drawn at 45 percent keeps a
name that reads. Its pieces show no names of their own while it shows. A group may hold a single
battery, which has no name of its own. It may hold a single piece that has one, which gives that
body another name for a while, as a wing of the army goes by its place first and by its regiment
later. Two groups may take turns to name one piece, so its name changes in place beside the body. With
`"wideLabel": true` a group may hold a single piece that has none, which names that body on a desk and
not on a phone. With `"near": true` a group's name shows only right beside its pieces, never at the
end of a lead line, for a body whose line would set the name against another unit. A group's window
may set its own fades, as a unit's does.
With `"phoneLabel": true` a group's name shows only on a phone, where a second group with
`"wideLabel": true` names the same men on a wider screen.

A phone has room for about five names at once and a desk for nine. A place or a group with
`"wideLabel": true` shows its name only on a screen wider than a phone, as a held line's does. A
place with `"beside": true` has its name just right of its point at every screen size, such as where
a route leaves to the left. A place's `wideAt` is the point of it where the name stands on a screen
wider than a phone, when a phone has no room there. "The donga" stands beside the men who hold it on
a desk, and farther down the gully on a phone.

A gun may be `taken`: `{ "t": 51300, "side": "c", "row": "rt-benning-report" }` turns the
battery to the taking side's color over 600 ms at `t`. The taking cites its own row or ruling,
names another side of the scene, and the battery fires no gunfire or salvo after it.

A source can have fewer guns taken than were posted. `lost`, `{ "from": 49900, "to": 51100, "row":
"rt-smith-battery" }`, fades one of the four from the map and leaves three to change color. It ends by
`taken`, and its `ruling` says what no source tells, such as where the gun went.

A gun or work that the words say is knocked out or taken leaves the map, unless a source says the
enemy used it again. It starts to fade once the words have said it and takes about a second and a
half. A work is a piece, so its `alpha` fades it. A gun has `gone`, `[54800, 56300]`, which starts
no earlier than its `taken`, and it fires nothing after. One that fell with no sentence saying so
stays as it is.

A battery stands on the map only while its source has it at that place. One that arrives during the
chapter has `come`, `[73400, 74600]`, and fades in across it, and fires nothing before it is there.
One that leaves has `gone`. A battery that moves is two guns, the first gone before the second has
come, so it is never drawn in two places.

A battery the words bring up rolls in: `from` is where it sets out, and it runs from there to `at`
across `come`, a second or more. No source gives the way it came, so its `ruling` says the way is
ours. One the words send off rolls out the same way: `to` is where it goes, across `gone`, and it
fades over the last second. A battery draws on top of any body it overlaps, so no bar hides it, and a
unit's name keeps off batteries while it has another spot.

A group may name batteries by `guns`, beside its `pieces` or without them, and shows only while each
is in place. A short line runs from the name to each battery, in the order `guns` lists them. The
first always draws, and another only where it has room.

A sentence's `refs` link words of its text to a mark about a person, so the person's page opens
from the caption: `{ "text": "John Reynolds", "mark": "reynolds" }`. The text itself is not
changed, so its clip and hash hold.

A sentence that gives a person's words takes a `credit`, whose words they are and who wrote them
down: `"credit": "Uguku, through an interpreter"`. It stands in the caption box, small and muted under
the sentence, while the sentence runs. Keep it to 56 characters, one line on a phone.

A sentence's `say` is the words sent to the voice when they differ from the caption. A voice reads
`1863` as a quantity, so any sentence with a year or a date in digits needs one with the year
spelled out: `"text": "June third, 1863."` with `"say": "June third, eighteen sixty-three."`. The
caption keeps its digits. The clip's hash is then taken from `say`, and every other word of the
caption must be in it, in order. Counts such as `51,000` need no `say`.

A salvo's `u` is where it lands along the struck piece's line, from 0 at the right end to 1 at
the left, as the piece faces. The side whose pieces carry intents draws over the other side,
and each side draws in the order its pieces are listed. Fray patterns seed on a piece's order in
the chapter, so reordering pieces changes how they fray.

Fire falls on a piece named by `target`, or on open ground: `land` is a point and `spread` how
far from it each shot falls, over 0 and up to 400 m, spread evenly over the disk. Fire on open
ground is gun or indirect fire, never a machine gun, never names a target too, and its row says
what ground the source names. It shows shot that misses, such as fire passing over a crest.

A battery's shot in flight is gun fire from the battery's `at` into the piece its row names, on
the battery's own `gunfire` schedule: the same `every`, starting 200 ms after the smoke.

#### Musket fire

Musket fire is two bodies trading fire: small dots crossing both ways between `piece` and
`target`, each body's dots in its side's color on a dark casing, while both show. Each body sends
about one dot a second at the other, 600 ms in flight, the way back half a beat behind the way out,
so the rate is the engine's and a musket fire sets no `every`. It is never scaled by strength,
since no source gives a rate. Smoke along a fighting front is the `fight` state's, as before.
The same engine draws a later war's small-arms fire: a rifle company and an enemy strongpoint, or
two companies, trade it the same way, under the same rules.

Touching enemy bodies never fire by default. Every musket fire is an engagement a source places,
cited by a `row`, never by a ruling alone: a row with the role `fire` whose `when` gives the day
and the hour or minute, read from a report that places the two bodies in contact. A row whose
time is only a part of the day, such as "afternoon", gives no fire. One row may serve several
pairs it names, as Wadsworth's report serves Cutler against Davis and the charge on the cut.

```json
{ "kind": "fire", "weapon": "musket", "piece": "iron", "target": "archer",
  "from": 37100, "ms": 2200, "row": "fire-iron-archer" }
```

Where a source has only one body firing, such as a volley into men ordered not to answer, the
fire is one way: `"oneWay": true` sends dots from `piece` to `target` and none back. Its row's
`side` is the side that fires, and the target has no `fight` state while it is fired on.

Its window runs while both bodies show, lie within 1,000 m of each other, the fight reach of S5,
and at least one of them fights. S19 holds all of this in the checker.

#### Dust

Dust is pale patches that rise along a line and drift on the wind. `route` is the line it rises along,
behind the side the wind comes from, and `at` is the point the middle of that line's dust drifts to, 100 m
or more away. It blows from `from` for `ms`, and cites the `row` that says there was dust or wind.

```json
{ "kind": "dust", "route": [[41.2931, 16.1302], [41.2952, 16.1461]], "at": [41.3032, 16.1367],
  "from": 49000, "ms": 57000, "row": "c-livy-dust" }
```

It comes up along the line first and opens the ground ahead of it at 100 m a second, while each patch goes
on at 13 m a second, so the first dust crosses a field in some ten seconds and then drifts slowly. It
settles over its last 3.5 s. Dust with a `from` of 0 lies over its whole way from the first frame, and dust
that lasts to the chapter's `endMs` does not settle, so two chapters in a row can share it. Its color,
speeds, and the size of its patches are ours.

It lies on the ground under every body, line, and name, and covers at most 35 percent of it. A veil of the
same dust goes over the bodies that hide the ground, at most 10 percent of them. Riders and light troops
are marks on open ground, so it stays under theirs. No name ever has dust over it. S13 holds the line, the
point, and the time in the checker.

#### Wash

A wash lays a side's color softly over a region, for land that goes over to that side. `route` is a ring
of three or more points around the region, and `side` is the side. It comes in over 1.8 s at `from` and
stays to the chapter's end, or fades out over the last 1.2 s of `ms`. It cites the `row` that says the
region changed hands.

```json
{ "kind": "wash", "side": "c", "route": [[41.0, 13.9], [41.6, 15.5], [40.1, 18.4], [37.9, 15.7]],
  "from": 113000, "row": "c3-15-south" }
```

The color is gone at the ring and rises inward from it, so no line shows and none of it spills past the
ring. A source seldom draws such a border, so say in the row's note whose the ring is. Where the land is
narrow and the color would be thin, let the ring run a few kilometers out to sea. It lies on the ground
under every body, line, and name. S13 holds the side, the ring, and the time in the checker.

### The held line

A held line is the position a side holds: a line in the side's color on a dark casing. It is a
fixture with the role `held`, sharing the works' geometry, so it is a `line` of two or more
points, names its `side`, has no `kind`, and cites a `row` or a `ruling` as any fixture does.
Its `label` is its name on the ground, beside the middle of its longest stretch.

Its `states` are the changes it goes through, in rising time, each from `from` to `to`. What a
change leaves lasts after its window. Between changes the line holds, so holding is never
written.

| State     | What the viewer sees                                                                                                                                                                                                                               |
|-----------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `forming` | The line draws on from its first point to its last, eased across the window, and is not drawn before it. A line with no `forming` is on the ground from the chapter's start.                                                                       |
| `bent`    | Its points move to the bend's own `line`, point for point, eased across the window, and stay there. The stretch beside every moved point takes the seam on the face the press came from, flickering while it moves and dying out over 1.5 s after. |
| `broken`  | A gap opens from its middle outward across the window, between the two shares of the line's length from its first point given as `gap`, and stays open. Each end of the gap frays.                                                                 |
| `fading`  | The whole line, its frays, and its name fade out together, eased across the window, and are not drawn after it. A line that would vanish where the next chapter does not draw it fades this way under the chapter's last camera move.       |

```json
"fixtures": [{
  "id": "blue-line", "role": "held", "side": "u", "label": "Blue line",
  "line": [[39.845, -77.234], [39.83, -77.235], [39.815, -77.234]], "row": "h-blue-line",
  "states": [
    { "kind": "forming", "from": 2000, "to": 9000, "row": "h-blue-forms" },
    { "kind": "bent", "from": 14000, "to": 18000,
      "line": [[39.845, -77.234], [39.83, -77.2322], [39.815, -77.234]], "row": "h-blue-pressed" },
    { "kind": "broken", "from": 22000, "to": 24000, "gap": [0.45, 0.6], "row": "h-blue-breaks" }
  ]
}]
```

In the field shot the line is 3 px in the side's color on a 6 px casing. In a close shot it
thins to 2.5 px on a 5 px casing at 70 percent, and the bars carry the frame. A gap's frayed ends
are drawn as in the field shot, at full strength, at every shot. The shot is read
from the stage's pixels per meter: 0.35 or fewer is the field shot, 0.6 or more the close shot,
eased between. At Gettysburg's latitude that is about map zoom 14.4 and 15.2. A phone pulls a
view's zoom out by its narrow pull, so a close view meant to stay close on a phone sets a small
`n` of its own. A tablet crops a view at the sides, so one that must show its whole width there
sets the middle pull `m`, where 1 shows all that a desk shows. A line era bar of the line's own
side replaces the line over its own length, at any shot. S18 holds all of this in the checker.

A line forms once and first, and fades last. A change starts after the one before it ends. Only a bend gives a
`line`, with as many points as the held line's own, and it moves at least one of them. Only a
break gives a `gap`, and two gaps do not overlap. An enemy piece never crosses the drawn line: it
passes only through a gap that has opened, so an attack that breaks through is written as a break
whose gap is open before the attacker reaches it. A shift moves a held line's changes with the
chapter's other times.

`internal/battles/testdata/chapters/held-drill` is a drill of all of this that never ships: a
blue line that forms, holds, bends, breaks, and fades at the end, a gray line that holds from
the start, a gray brigade that goes through the gap, and close shots of the gap and of a brigade
standing on the line.

### Days, acts, and the clock

A battle of more than one day tells the viewer which day and hour it is in four places, all
read from the scene file.

| Field                 | Where it goes                                                                                                                                  |
|-----------------------|------------------------------------------------------------------------------------------------------------------------------------------------|
| Chapter `act`         | The act the chapter belongs to: `Before`, `Day 1`, `Day 2`, `Day 3`, or `After`. The rail groups chapters by act and writes the act's name over the whole group, so it shows on a phone when no chapter title fits. The playing chapter's title sits after its act's name, and moves left or runs past its own stretch of the rail when it needs the room. The other days' names are landmarks: the title never touches one. Its own day's name, `Before`, `After`, and the other chapters' titles hide when it needs their room. That holds for `Before` and `After` even while a chapter of their own plays. A title with no room to show whole is cut with an ellipsis, and one that would show less than half its text is left off. A chapter with no act groups by its `day`. |
| Chapter `clock`       | Timed chip labels, each `{ "at": ms, "text": "July 1 · about 10 a.m.", "row": "u-wadsworth-tablet" }`. The chip beside the title reads the latest label at scene time, and shows `day` before the first one. The hour is as exact as the row and no more. |
| Scene `span`          | The whole battle's dates, such as `July 1 to 3, 1863`. It shows on the opening card, after the battle's name, and beside the battle's name in the top bar. |
| Scene `acts`          | The day card of each act, `{ "name": "Day 3", "card": "Day three. Friday, July 3, 1863." }`, listed in the order the chapters reach them. The title card of the first chapter of an act shows the card above the title, in place of the kicker. An act with no entry has no card. |

A kicker writes the month before the day: `Gettysburg · July 1, 1863 · Morning`.

```json
{
  "span": "July 1 to 3, 1863",
  "acts": [{ "name": "Day 1", "card": "Day one. Wednesday, July 1, 1863." }],
  "chapters": [{
    "id": "july1-morning", "day": "July 1", "act": "Day 1",
    "clock": [
      { "at": 0, "text": "July 1 · 8 to 9 a.m.", "row": "u-gamble-tablet" },
      { "at": 20400, "text": "July 1 · about 10 a.m.", "row": "u-wadsworth-tablet" }
    ]
  }]
}
```

A shift moves a chapter's clock labels with its other times.

A battle whose sources give no hours tells the time of day in words. Each clock label then carries a
`fromSunrise`, the minutes from the battle day's sunrise to the time its words stand for, under 0 before
that sunrise. It keeps the labels in order and never shows, so it claims no hour.

```json
"day": "216 BC",
"clock": [
  { "at": 0, "text": "216 BC · Sunrise", "row": "c-sunrise", "fromSunrise": 0 },
  { "at": 78000, "text": "216 BC · Morning", "row": "c-second-hour", "fromSunrise": 140 }
]
```

Once one label of a scene has a `fromSunrise`, S15 asks it of all of them. The numbers rise inside a
chapter, and a chapter opens no earlier than the one before it closed. A label holds no digit but those of
its chapter's `day`, and no caption, voice line, title, name, or note in the scene names an hour, whether
as `7 a.m.`, `10:30`, `0630`, `2nd hour`, `o'clock`, or `noon`.

#### Night

The clock chip also sets the light. Past sundown the ground and its water dim, and the pieces,
lines, names, and effects draw over them undimmed, so they read as well as by day. No field turns
it on: a chapter whose clock passes sundown dims, and one whose clock stays in daylight looks as
it always has.

Each label gives one of four steps.

| Step      | Dimming | A label with an hour                  | A label with words and no hour                                                                          |
|-----------|---------|---------------------------------------|---------------------------------------------------------------------------------------------------------|
| Day       | none    | the sun 6° up or higher               | any words not below, such as `evening`, `morning`, or a date                                            |
| Dusk      | 35%     | the sun under 6° up                   | `dusk`, `sunset`, `sundown`, `twilight`, `toward evening`, `first light`, `dawn`, `daybreak`, `sunrise` |
| Nightfall | 70%     | the sun down, to 6° under the horizon | `nightfall`                                                                                             |
| Night     | 100%    | the sun more than 6° down             | `night`, `after dark`, `darkness`                                                                       |

An hour is read as `7 p.m.`, `10:30 p.m.`, `8 to 9 a.m.` (its first hour), `noon`, or `midnight`,
and wins over any words beside it. The sun's height comes from NOAA's general solar position
formulas at the latitude of the chapter's `frame`, or the scene's, on the label's date, or the
chapter's `day` when the label names none. An hour with no date anywhere gives day. The hour is
read as local mean time, the time a place's clocks kept before standard time. At Gettysburg on
July 2, 1863 that puts the sun 6° up at 6:52 p.m., sunset at 7:32, and the end of civil twilight
at 8:04 p.m., matching the Naval Observatory's sunset of 7:41 p.m. and twilight's end at 8:13 p.m.
Eastern time, nine minutes east of the town. A scene whose sources give zone time will need an
offset field before it carries a clock.

Two rules read a label with its neighbors. An `evening` with no hour takes the light of the next
label when that label gives an hour on the same date, which says how late the evening was, so
`July 1 · evening` before `July 1 · about 7 p.m.` is dusk. A stretch of labels past dusk shorter
than 6 s, to the next label or the chapter's end, goes only to dusk, so a brief night does not
flash dark and back.

Full night is the floor: the ground at half its brightness and 60 percent of its color, and never
darker. Every change of depth eases over 2.5 s of scene time from where the light stood, so a
scrubbed frame and a played one dim alike and none snaps. A label at a chapter's start holds from
its first frame, behind the title card. `?off=night` shows a chapter without the night look.

A chapter's `shade` is a stretch when part of the sun is covered, as in an eclipse: `from`, `to`, and
the `row` that says so. The ground goes 12 percent darker over 2.5 s from `from`, and eases back over
2.5 s from `to`. It never adds to the night look: the darker of the two holds.

### Chapters on their own ground

A battle's prologue and its retreat happen far from the field. A chapter there takes its own
`frame` and `ground`, and every chapter without them uses the scene's.

| Field&nbsp;&nbsp;&nbsp;&nbsp; | Meaning                                                                                                                                                                                                                                                                                                                                                                         |
|-------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Chapter `frame`               | The origin of the chapter's meter frame, `[lat, lon]`. Put it at the middle of what the chapter shows. The overlay projects the chapter about it, so a flat frame's drift stays small at a region's edges.                                                                                                                                                                      |
| Chapter `ground`              | The ground the chapter is drawn on, every field of the scene's `ground`. It carries its own `credit`, which the stage shows while the chapter plays.                                                                                                                                                                                                                            |
| Ground `scale`                | `field`, `county`, `region`, or `continent`. A ground with none is a field. The scale sets the checker's box around the frame and its speed limit, below. A continent's names and signs reach across a sea, and its bodies keep a field's speed limit.                                                                                                                          |
| Ground `low`, `high`          | The tint's height ramp. Set it for the chapter's own ground: a region with mountains needs a ramp that reaches them, or every ridge is the top color. The stage counts a height more than 1,000 m below `low` or above `high` as missing and fills it from the heights around it, so a corrupt patch in the public terrain tiles draws as ground and not as a checkered square. A patch that reaches sea level gets past that rule, so `scripts/mend_heights.py` cuts a mended copy of each such tile and the stage loads that one. |
| Ground `wide`                 | A second height ramp, `low` and `high`, for a ground wider than a field whose chapter opens on the whole country and then falls to one field. The far views take it, and it fades out from zoom 10 to 12, where the ground's own `low` and `high` take over. |
| Ground `quietFar`             | Set on a ground with a `wide` ramp to draw the far view quietly, so its names and signs lead: about half the relief contrast, rivers a third thinner, and a darker halo round place names. It gives way to the field's look from zoom 10 to 12. |
| Ground `grass`                | Set on open grassland the camera comes close to. Closer than about 200 meters on the scale bar the height data has no detail left and its slopes read as blurred cloth, so the stage softens the relief there and lays a fine, even grass grain over it. The grain comes in from zoom 14.4 to 15 and is ours, not a record of what grew. |
| Ground `crag`                 | A steep hill the battle turns on, shaded so it reads as a hill. `foot` is its foot's height in meters, `line` the closed contour there, and `crest` the high line, all from `scripts/trace_crag.py`. `row` is the row that places the hill. The ridge is sharpened in the shading alone, never in the heights, so the ground's `credit` says that is ours.                      |
| Ground `rivers`               | A GeoJSON file of river lines in the battle's public folder. The stage draws them over the hillshade with no names. On a ground with a `valley` the river widens as the view comes down, about as wide as its water.                                                                                                                                                            |
| Ground `valley`               | A soft pale band over a river's flat valley floor, for a river whose old course is unknown: `url`, a picture in the battle's public folder, and its `corners`, `[lon, lat]` from the top left round by the top right, both from `scripts/cut_valley.py`. It is 12 percent strong with no edge line. S12 fails one with no `rivers`, no picture, or corners that are not a box.  |
| Ground `dry`                  | Draws the ground in dry summer colors, stubble and straw, in place of green. Say in the `credit` that the colors are ours.                                                                                                                                                                                                                                                      |
| Ground `warmSun`              | Set to lay a little warm color over the ground while a low sun dims it, at dawn, sunrise, and dusk. Only the ground takes it, so the sides' colors stay as far apart as by day. Say in the chapter's note or `credit` that colors are ours.                                                                                                                                     |
| Ground `heights`              | A folder of the ground's own height tiles, to zoom 14, in the battle's public folder, for a place where the shared tiles are wrong. `scripts/mend_heights.py` and `scripts/calm_heights.py` write one. Its `tiles.json` lists the tiles it holds, and the stage asks for no other. Say in the `credit` what was changed.                                                        |

| Scale    | Box around the frame | Speed limit for a piece | Sized for                                   |
|----------|----------------------|-------------------------|---------------------------------------------|
| `field`  | 15 km                | 300 m a scene second    | The battlefield itself                      |
| `county` | 60 km                | 1,200 m a scene second  | Chambersburg to York, Carlisle to Taneytown |
| `region` | 300 km               | 6,000 m a scene second  | Fredericksburg to Harrisburg                |

The title card stands in the upper part of the wide shot. When a unit would lie under it there at any
moment it shows, it moves to the nearest height that is clear of every unit, the chrome, and the
caption, and stays there until it fades. A chapter needs no setting for this.

Every change of chapter puts a veil over the map behind the title card. Scene time and the
narration hold until the new view's tiles are in, or for 5 s at most, and the veil lifts over
400 ms. On the same ground the camera cuts to the new view under the veil. When the next
chapter's ground differs from the one on screen, the stage changes the map's style under it.
There is no animated zoom from one ground to the other. Two chapters whose grounds differ only in
their credit share the map.

A region ground is modern physical data, credited as such: relief from the terrain tiles and
rivers from Natural Earth, which is public domain and has no roads or modern towns in its
physical theme. Where Natural Earth lacks the rivers a story needs, take them from OpenStreetMap and
credit its contributors. Towns of the day go on it as names only, in the chapter's `places`. It has no
roads until a sourced period map of them exists. Name the rivers the story needs in `names`
with `"kind": "river"`, laid along the river, so the narration may name them.

Cut a region's rivers from the two Natural Earth files `ne_10m_rivers_lake_centerlines.geojson`
and `ne_10m_rivers_north_america.geojson`, from the geojson folder of the Natural Earth vector
repository, to a box as west, south, east, and north:

```bash
python3 scripts/cut_rivers.py -79.6 38.6 -75.6 41.0 web/public/scenes/<battle id>/rivers.geojson \
  ne_10m_rivers_lake_centerlines.geojson ne_10m_rivers_north_america.geojson
```

It also reads a saved Overpass answer, asked for with `out geom`. A river mapped as a relation draws as
a main stem and one mapped as a single way as a branch, and points under 15 m off the line are dropped.
For a river the camera comes close to, put `--near` before the box: it drops only points under 3 m off
the line.

#### A field beside a river

Nobody knows where a small river ran in an ancient battle. Draw today's river, from a map with a credit,
and never a guessed one. Lay the `valley` band over the floor it could have run on, and say in the
`credit` that the ground is today's:

```bash
python3 scripts/cut_valley.py 15.98 41.22 16.30 41.385 \
  web/public/scenes/<battle id>/rivers.geojson web/public/scenes/<battle id>/valley.png
```

The shared height tiles are good to a few meters, and on a plain that noise draws as patches. Even it out
on the flat ground, and leave the hills at their own height. A field by the sea gives a point of open
water last, so the shore draws clean:

```bash
python3 scripts/calm_heights.py 16.10 41.265 16.25 41.36 \
  web/public/scenes/<battle id>/heights 41.372 16.235
```

#### A plan laid on the ground

When no one has found the exact field, draw the battle as a plan in meters and lay the whole plan on the
real ground. It is `plan.json`, beside the scene. In it `x` runs along the battle line away from the
river and `y` up behind the side at the top. `units` holds each body's keys by chapter, as a `front` of
seven points with their `depths`, as a rectangle `at` a point, `wide` and `deep`, or as an `oval` `at` a point,
which gives half its width and half its height and holds the keys of a ring. `camps` and
`crossings` are points. `placing` is where the plan's point lies and which way its up points.

`scripts/fit_plan.py` finds the placing. It slides the plan along the bank by up to 1 km and turns it by
up to 15 degrees until the main lines lie on slopes under 3 percent, takes the smallest move that does,
and writes that one slide and one turn. `--look` prints the numbers and writes nothing:

```bash
python3 scripts/fit_plan.py data/scenes/<battle id>/plan.json web/public/scenes/<battle id>/rivers.geojson
go run ./cmd/planput -plan data/scenes/<battle id>/plan.json
```

`planput` prints every body as scene keys. Take each body's place from it, and a ring's keys too. A body
moved on its own fails rule P3.

#### March routes

A column's march at county or region scale is a route in the chapter's `routes`: a headed
ribbon along the towns it reached. Each town is a solid dot from the moment the head reaches
it, placed and dated by its row. The path between two towns is ours, so it is drawn dashed and
lighter, and the stage says "Route between towns drawn by us." while the chapter plays. The
head moves evenly in scene time along a straight leg from one town to the next, and every
town's name lies on the ground from the start, beside its dot on the side away from its legs.

```json
"routes": [{
  "id": "ewell", "name": "Ewell's corps", "side": "c",
  "towns": [
    { "name": "Williamsport", "at": [39.6007, -77.8211], "t": 3000, "row": "p-crossings-rodes" },
    { "name": "Chambersburg", "at": [39.9376, -77.6611], "t": 12000, "row": "p-ewell-chambersburg" }
  ]
}]
```

A town's `row` places the column at the town on a day: it carries the town's point, a `when`
with a `day`, and the route's `side`. A row read from a report usually takes its point from the
town's OpenStreetMap row, as `named-ground`. A town has no `ruling`. A route is not held to a
piece's speed limit. Each leg is instead bounded by its two towns' rows: the later town's day
never comes before the earlier's, and the chip's date at the moment the head reaches a town is
that town's day. The chip's labels for a march are best the towns' own rows.

#### The far place

A place too far for the map, such as Vicksburg on July 4, is a corner card: its date, what
happened there, and a small locator of the land between the map and the place, with a ring
where the map is and a lit dot at the place. The chapter's `far` shows it from `from` until
`until`. It cites a `row` or a `ruling` as any placement does. The card lies outside the
chapter's box, since a place inside it belongs on the map. The end card's one far place uses
the same card.

```json
"far": { "text": "Vicksburg surrenders to Grant.", "date": "July 4, 1863", "at": [32.3526, -90.8779],
         "from": 26000, "until": 34000, "row": "f-vicksburg-surrender" }
```

A route's `named` holds the windows, as `[from, to]`, when its name shows at its head, fading
500 ms each way inside the window. A route with none always shows its name. A town's
`priority` holds the windows when its name ranks over route and unit names, so a crowded frame
keeps the town and drops a route's name instead. The Road South ends Imboden's wagon train's name
after the river beats, and The Invasion gives Frederick priority in its last view.

A route may be `renamed`: `{ "t": 100300, "name": "Meade's army", "row": "p-meade-command" }`
changes its name in place over 700 ms from `t`, such as when its commander changes. The change
cites its row.

`internal/battles/testdata/chapters/frame-drill` is a drill of all of this that never ships: a
region chapter with a march of three dated towns and a far place, then a field chapter at
Gettysburg.

A route may have `alpha`, opacity keys as a piece has: `[[101300, 1], [102800, 0.35]]` leaves a
faint ribbon and head. Its town dots and its name keep their strength, so a name that should go
with it ends by `named`.

A route with `"bare": true` draws only its dashed line, its head, and its own name, for a far view of
a field chapter where a few names must lead. Its towns show no names and no dots, so a town the
sentence says needs a name in `places`. Its towns keep every rule of a route's, rows and days. A bare
route is gone before its first town's time and once its `alpha` ends at 0, and in a chapter whose
routes are all bare the stage says "Route drawn by us." only while one shows. The first chapter of
Isandlwana draws the British over the Buffalo River and the king's army toward the hill this way.

#### Lit roads

A fixture of kind `road` lights one road of the day over the ground's own, in the same warm cream,
which the night look does not dim. Its `line` runs from its far end in, its `laid` window lights it
that way, and its `ruling` says what it was traced from. Ten Roads lights ten at once as the
sentence says they met.

#### Trails

A fixture of kind `trail` is the way people took over open ground where no road ran: a pale dashed line
with a dark edge. Its `laid` window traces it from its first point to its last, a `gone` window fades
it, and its `ruling` says what it was traced from and which part of it is ours.

#### Tents

A fixture of kind `tents` is one camp: small pale marks in strict rows, `at` the place its `row` gives.
The marks keep their size on the screen, 6 px on a desk and 4 on a phone, so a wide view draws fewer
of them and a far view none. One mark is not one tent, and the chapter's `note` must say so. A `laid`
window puts them up row by row, and a `gone` window takes them down the same way. They never move and carry no name: a name for the camp is a place, set
off the marks.

#### Camps

A fixture of kind `camp` is one army's camp as a plain outlined rectangle, for a camp whose place and
size no source gives closely. It stands `at` its middle, `size` meters wide along its front and deep
behind it, `[640, 480]`, with its front `facing` the way a piece's does. Its `side` colors it: a dashed
line in the side's own color, or in its `light` shade where the color is dark, over a thin wash of the
same. A `laid` window draws the outline from the left end of its front round by the right, and the wash
comes in as it closes. A `gone` window fades it. Its `label` stands beside it in the `labels` windows,
which best start as the outline closes. Its `ruling` says which part of the place and the size is ours.

#### Ruins

A fixture of kind `ruin` is a town that lay in ruins: a low broken wall, `at` the place its `row` gives.
It keeps its size on the screen and carries no name: the town's name is a place, with `beside` so it
stands clear of the mark. Camps and ruins fade out of a far view.

#### Cities

A fixture of kind `city` is a dot in its `side`'s color, for a far view that says which army comes from
where. `at` is the place its `row` gives, and its name is a place, with `beside`. A ring runs out from it
once in each `lit` window, `[[10700, 12700]]`, at least a second long, when the words first say it.

#### Earthworks

A fixture of kind `trench` is a line of earthworks. `lit` holds the windows when it draws about twice
as bright, `[[36500, 43500]]`: it brightens over a second and settles back over the last. Light the
works a sentence speaks of, for as long as it speaks. With an `at`, its `label` stands there with a
line back to the nearest point of the works, and `wideAt` is that place on a screen wider than a
phone. That name takes its room before the units' names, but gives way to one the sentence says, so
where both do not fit the lit works do the telling.

#### Fences

A fixture of kind `fence` is a fence the men had to cross: a pale rail with small posts, under the troops.
Its `line` comes from its `row`, and the posts' spacing is ours. `lit` holds the windows when it draws
brighter and wider, as a trench's does. It takes no name, place, or side.

#### Burial plots

A fixture of kind `plot` is one section of a burial ground, such as a state's lot in the
Soldiers' National Cemetery. It is a single place with a `label`, a count of `graves`, and a
`wedge`, the ground it covers on the plan: the inner and outer edge `r` in meters from `center`,
the bearing of each side (`from`, `to`) at the inner and at the outer edge, and how many curved
`rows` of graves it holds. Each grave is one headstone, spread along the rows by their length.
Under 3 px a meter, as on a phone, one stone stands for four, and the chapter's `note` must say
so. The outline draws on across `laid`, the graves to come show as faint outlines, and `fills`
raise stones row by row, each fill easing from the share before it and holding after. The plot's
`row` places it, and each fill cites its own `row` or `ruling`. A plot never empties: each fill
starts once the plot is laid and the fill before it is done, and reaches a higher share, at most 1.

The outer ring is named from outside the half circle and the inner ring from the open middle, with
a thin line to a section that is not next to its name. No line crosses another section. Where the
middle cannot hold the inner names, as on a phone, all of them stand outside and take turns across
the `labels` window, so each shows once. A test fails if any name finds no room at a phone, tablet,
or desktop size, or if a line crosses another section at a size not on its list of exceptions.
A label's `wideAt` is where it stands on a screen wider than a phone, when other names need the
ground at `at`.

```json
{ "id": "lot-17", "kind": "plot", "at": [39.8202993, -77.2315459], "label": "New York",
  "labels": [[48600, 62100]], "row": "cem-lot-17", "graves": 866, "laid": [44600, 50600],
  "wedge": { "center": [39.8197789, -77.231212], "r": [62.3, 96], "from": [-0.9, -0.8],
    "to": [-55.5, -55.2], "rows": 9 },
  "fills": [{ "from": 53600, "to": 60600, "share": 0.3342, "row": "cem-reburied-dedication" }] }
```

Gettysburg's The Cemetery draws the 22 lots of William Saunders's plan, each its own grade 2
row read from the plate in the 1865 Revised Report and sized by that report's synopsis of
burials. The plate is laid on the map from the monument, its north arrow, and its scale bar,
and each row's note gives how far the plate's roads land from today's.

#### The size chart

`chart` sets two armies' sizes side by side while the map dims. From `from` to `to` the bodies stand in two
rows, foot above and horse below, each side in its own column. `personM2` is the ground every person
covers, the same for all, so the areas can be compared by eye. Each entry of `bodies` has a `name`, a
`side`, a `kind` (`foot` or `horse`), its `people`, how many meters `deep` it is drawn, the time `at` which
it comes in, a `row`, and a `ruling` where the drawing is ours. Fade the bodies on the map before the chart
comes in, so nobody takes one for the other. S25 checks it.

#### A bigger ground name

An entry of `names` may give a `size` in px, 10 to 24, when its name must stand out, e.g. the river a battle
is fought beside. A river's name with its own size is also drawn lighter. Lay it along a straight stretch.

#### The document a chapter quotes

A chapter that quotes a text, such as a speech, may offer it whole. Its `document` gives the
link's words (`read`) and the address of the copy the rows cite (`url`), and the words of a
button (`hear`) that plays a reading of that copy (`clip`, speaking `text`). The viewer starts
the reading by choice, and it pauses the scene. Both show from `from` until `until`, and again
on the chapter's end card. The reading's clip goes in the audio manifest like a sentence's, and
the button hides when the manifest's text hash does not match `text`.

```json
"document": {
  "read": "Read the full Address",
  "url": "https://www.loc.gov/exhibits/gettysburg-address/ext/trans-nicolay-copy.html",
  "hear": "Hear the full Address", "clip": "cemetery-address.m4a",
  "text": "Four score and seven years ago ...",
  "from": 77700, "until": 98700, "row": "cem-address-loc"
}
```

#### The next battle

The last chapter's end card offers, beside "Back to the battle" and "Watch again", the next
battle by date in the same war. The battle endpoint sends it as `nextInWar`: of the battles in
the same war that are checked by hand and have a replay or a schematic, the one that starts
first after this battle starts, or on the same day and ends later. A battle dated to the year
only is never chosen, and neither is one the scene lists in `partOf`, the catalog ids of the
larger battles this one was part of: Omaha Beach lists `normandy-1944`. When there is none, the
button does not show. It opens that battle on the globe with its replay playing. The button reads
"Next in the" and the war's `short` name from its record in `data/wars.json`, such as "Civil War",
or the war's full name when the record has no short one. A name that takes no "the", such as World
War II or Caesar's Civil War, goes without it. The battle endpoint sends the short name as
`warShort`.

### Every placement cites a source

A key, fixture, held line change, plot fill, gun, mark, intent, far place, or document carries
a `row` (a row id from `rows.json`) or a `ruling` (the owner ruling that set it, e.g. "reading 2,
12-02 23:43"). A grade 3 row is a gap, and nothing may be drawn from it.

Where the sources disagree on something the chapter draws or speaks, such as an hour or a march,
the chapter's `note` says so in plain words. The stage adds it to the sources credit while the
chapter plays.

A row gives the source's title, the part and page it was read from, its address, the words
read, and a grade: 1, 2, R, C, T, or 3. A grade 3 row records what was searched and why nothing
was found, so it may have no address, but it must say why in its note. A grade T row rests on
the battle's Wikipedia article alone: it quotes the article at a pinned revision, its address
is an `https://en.wikipedia.org` article address with `oldid=`, its `claimed` is that revision's
date as `YYYY-MM-DD`, and it never carries a coordinate or a `position`, `path`, `gun`, or `site`
role.

A row also says what it is and how it was placed:

| Field&nbsp;&nbsp;&nbsp;&nbsp; | Meaning                                                                                                                                            |
|-------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------|
| `role`                        | `position`, `path`, `ground`, `gun`, `person`, `claim`, `number`, `time`, `fire`, or `site`. A row about several units or both sides is a `claim`. |
| `pieceId`                     | A short id for the unit the row is about, shared by every row about that unit, e.g. `kemper-brigade`.                                              |
| `side`                        | The side key of the unit or person, e.g. `u` or `c`.                                                                                               |
| `echelon`                     | `army`, `corps`, `division`, `brigade`, `regiment`, `battalion`, `battery`, `company`, or `headquarters`.                                          |
| `when`                        | The row's `time` read into `day`, `from`, `to`, and `part`, with a `precision` of `minute`, `hour`, `part`, `day`, or `order`.                     |
| `derive`                      | How the coordinate was found: `page-line`, `map-element`, `survey-layer`, `sheet`, or `named-ground`.                                              |
| `at`                          | The ground row a `named-ground` coordinate stands on.                                                                                              |
| `claimant`, `claimed`         | Who makes a grade C claim, and the date it was made as the row gives it, or `undated`.                                                             |
| `scholar`, `work`             | Whose reconstruction a grade R row follows, and the work it is read from.                                                                          |

`when` holds only what the row's own `time` says. A clock written without a.m. or p.m. is not
read. `order` means the row gives no time that can be read and holds only its place in the
chapter.

`go run ./cmd/quality -rows-in <draft> -to data/scenes/<battle id>` checks a draft rows file
against the row rules and writes it as that folder's `rows.json`, or refuses it and prints one
line per problem. A draft with an unknown field or two rows with one id is refused.

### The checker

`go run ./cmd/quality -scenes` checks every scene and its rows and prints one line per
problem. `go test ./...` runs the same checks over every scene folder, so a bad scene fails
the build.

| Rule | It fails when                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
|------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| S1   | A piece's keys do not rise in time, a time is outside 0 to `endMs`, or a window runs backward                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| S2   | A place is farther from the chapter's frame, its own or the scene's, than its ground's scale allows (field 15 km, county 60 km, region 300 km, continent 1,000 km), or over 6 degrees from the catalog point, 9 on a continent. A far place is not checked here                                                                                                                                                                                                                                                                   |
| S3   | A placement has no `row` and no `ruling`, its row does not resolve, or its row is grade 3                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| S4   | A piece covers over 300 m in one scene second on a field, 1,200 m on a county, or 6,000 m on a region, or a point of a ribbon's front does while its place holds. A march route is not a piece and is bounded by S16 instead                                                                                                                                                                                                                                                                                                      |
| S5   | Two enemy pieces overlap by over a fifth of the smaller one for over a second outside a fight, or a fight has no enemy within 1,000 m at any moment                                                                                                                                                                                                                                                                                                                                                                               |
| S6   | A clip ends later than 400 ms before the next sentence, its text hash does not match, or its word times, when it has them, run out of order or past its end                                                                                                                                                                                                                                                                                                                                                                       |
| S7   | Nothing starts in a sentence's window                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| S8   | The narration names a feature that is not drawn in the chapter                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| S9   | A beat names a missing view, beats overlap, pitch passes 60, or a tilt window leaves the chapter                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| S10  | A person mark has no clean https link or no row, a ref is not found once in its sentence or names no person mark, a sentence names a person in their mark's window without a ref, or one name carries two links. A clean link has every space, parenthesis, quote, and bracket percent-encoded, or a mark that ends its badge with its label has no person or no label windows                                                                                                                                                    |
| S11  | A label is over four words, or two pieces or chapters share an id; or a group has no name or no window, shares an id, names under two pieces and not one with a name of its own or one on a wide screen, one that does not exist, or pieces of two sides, or shows while one of its pieces shows its own name or one of its batteries is not in place                                                                                                                                                                                                                                             |
| S12 | An ease, state, piece kind, or sizing is not in the vocabulary, a key has a via and a pivot, a pivot key misses its turn by over 1 m, a march leg is under 800 ms, a stop leg under 520 ms, a `look` is not one the engine has, is on a piece of another kind or on one person, or has a state other than a plain fight, break, or surrender, a `trail` is on a piece other than a body of foot, horse, or ribbon or on one with a `wake`, runs while the piece stands still, or fades in under 2 s, a non-waver has ramp, sway, or stragglers, a non-broken state has shards, a state other than a fight has a firing part or fires both ways, a firing part is not two shares at least 0.1 apart from -0.5 to 0.5 or goes with fire both ways, a piece other than armor, a craft, a warship, or a strongpoint burns, or a fire trench, antitank wall, or wire is not a line or names no side of the scene; a mass gives no strength, does not cover 15 or 50 square meters a person within 5 percent, covers more or less for each person than another mass that shows with it, has a loose key outside 0 to 1, or has sway, shards, a firing part, or fire both ways, or a piece that is not a mass has a strength, a soft edge, a loose key, figures, or a pinned state; a mass's figures are not 3 to 20, or it has a strength, a soft edge, or is a symbol as well; a track or a road has no line or no ruling, takes a place, label, or side, or its laid window does not run forward; a camp is not a single place, has no name, no size from 20 to 2,000 m a side, or no side of the scene, or its laid window does not run forward, a ruin has no row or takes a line, label, or side, a city has no row, takes a line or label, names no side of the scene, or sends out its ring in under a second, or a fixture other than a camp has a size or a facing; a fixture other than a trench or a city, or a piece other than foot, horse, or ribbon, is lit, or either for under 2 s, or has a place for a name it does not have, or for a wide screen only; a ground's scale is not `field`, `county`, or `region`, a quiet far view has no wide ramp, or a chapter's own ground has no credit|
| S14  | Two landing craft come within 20 m of each other or their tracks cross while both show, or a tank that fires faces over 20 degrees off its target                                                                                                                                                                                                                                                                                                                                                                                 |
| S15  | A clock label has no words, no row, a row that does not resolve, or a grade 3 row, or its time does not follow the label before it or is outside 0 to `endMs`; in a scene with a clock told in words, a label has no `fromSunrise`, one that does not follow the label before it, or a digit that is not its day's, or any words of the scene name an hour; a scene that names acts leaves a chapter without one, or an act's chapters do not sit together; a scene of more than one act has no `span`; or a day card has no words or names an act the chapters do not reach in that order                                                                                                                                     |
| S16  | A march route has no id of its own, no name, a side the scene lacks, or under two towns; its towns are unnamed or not in rising time; a town has no row, or its row does not resolve, is grade 3, gives no day as `YYYY-MM-DD`, gives no point or one over 1 km from the town's, or is about the other side; a later town's day comes before an earlier's; or the chip reads another day at a town's time                                                                                                                         |
| S17  | A far place has no text or no date, its window does not run forward, its point is not on the globe, or it lies inside the chapter's box                                                                                                                                                                                                                                                                                                                                                                                           |
| S18  | Works have states, a role is not `held`, or a held line has a kind, is not a line, or names no side of the scene; a state is not `forming`, `bent`, `broken`, or `fading`, does not run forward, or starts before the last ends; a line forms after another change or changes after a fade; a bend has another count of points or moves none; a gap is missing, not two rising shares from 0 to 1, or over an earlier one; or an enemy piece crosses the drawn line outside an open gap                                           |
| S19  | Musket fire is not between two pieces of two sides, a piece is not foot, horse, a company, a mass, or a strongpoint, it cites no row, or its row is not a `fire` row with a day and an hour or minute; `oneWay` fire is not from its row's `side`; or at some moment of its window a body does not show, the two lie over 1,000 m apart, neither fights, or the target of `oneWay` fire does. S13 also fails `oneWay` on other fire, and musket fire that comes from a point, falls on open ground, sets an `every`, or lasts no time |
| S20  | A plot is not a single place, has no label, no wedge that runs outward between two sides, no rows, or no graves; its laid window or a fill does not run forward, a fill starts before the plot is laid or the fill before it is done, or reaches a share not above the last or over 1; or a fixture other than a plot has a wedge, graves, or fills, or one other than a plot, a track, a road, a trail, tents, or a camp is laid                                                                                                                                                                                                                                   |
| S21  | A document has no link or button words, no text, no clip, or a window that does not run forward, its link is not a clean https link, or its clip is not in the audio manifest or speaks other text                                                                                                                                                                                                                                                                                                                                |
| S22  | A sentence's spoken words, or a document's text, hold a year or a date in digits, or a sentence's `say` leaves out a word of its caption                                                                                                                                                                                                                                                                                                                                                                                          |
| S23 | A ribbon's key does not give seven points that run from its right end to its left and seven depths over 0, its `len` or `depth` is over 1 m off what they give, its grain is not `files`, `companies`, or `parts`, it faces a side other than `front`, `left`, or `right`, it gives a `gap` outside 0.1 to 0.8 or on a body of `parts`, or it has a state other than a plain fight, break, or surrender; a key that turns it to another side also moves or bends it, or comes under 1,500 ms after the last; a piece that is not a ribbon has any of these; or, at any quarter second while two enemy ribbons both show, in a fight or out of one, their fronts cross or one stands in the other; or a piece breaks that is not a ribbon of `files`, or a break takes a part of the front that is not two rising shares from 0 to 1|
| S24  | A ring has no id or a piece's, its middle is not a ribbon of `files`, it has under two arcs, an arc is under 15 degrees, out of order, of the middle's own side, in it twice, or neither a ribbon nor a bar of `troops`; a body of it has a key after the ring has formed; it has no key by then; a key is not an oval with a size, or gives more than a place, a size, and an ease; its middle thins or a seam leaks before it has formed; or a leak goes through a seam it does not have or one that already leaks, or reaches nowhere. Its windows, keys, and leaks fall under S1 to S4 as a piece's do |
| S25  | A size chart gives a person no ground, has a body on a side that is not in the scene, of a kind other than `foot` or `horse`, with no name, or with nobody in it, two bodies of one kind on one side, one side alone, or bodies of one kind that are not equally deep                                                                                                                                                                                                                                                                                                                                      |
| R1   | A row has no source title, no place in the source, or (unless grade 3) no address                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| R2   | A row quotes nothing, or says it was placed from memory                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| R3   | A row's grade is not 1, 2, R, C, T, or 3                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| R4   | A grade 3 row has no note saying why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| R5   | A role, echelon, or precision is outside the vocabulary, or a position row has no `pieceId`, `side`, or `when`                                                                                                                                                                                                                                                                                                                                                                                                                    |
| R6   | A row has a coordinate with no `derive`, a `derive` outside the vocabulary, or a latitude without a longitude                                                                                                                                                                                                                                                                                                                                                                                                                     |
| R7   | A `named-ground` coordinate names no ground row with a coordinate, or lies over 800 m from it                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| R8   | A grade R row has no scholar or work, or a grade C row has no claimant or no claim date (`undated` counts as one)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| R9   | A grade T row quotes nothing, its address is not an https en.wikipedia.org article with `oldid=`, its `claimed` is not a `YYYY-MM-DD` date, or it has a coordinate, points, or a `position`, `path`, `gun`, or `site` role                                                                                                                                                                                                                                                                                                        |
| P1   | A plan's placing slides it over 1 km or turns it over 15 degrees, its up is not the start's with the turn, or its point lies farther from the start than the slide and the bank allow                                                                                                                                                                                                                                                                                                                                             |
| P2   | A plan's front does not have seven points along the line with as many depths, its times do not rise, or a body's side is not one of the scene's                                                                                                                                                                                                                                                                                                                                                                                   |
| P3   | A scene with a plan has a body the plan lacks, or a key that stands over 1 m from every key the plan gives that body in that chapter, or faces another way, or a ring's key does or is another size                                                                                                                                                                                                                                                                                                                               |

A chapter may have no pieces, as Gettysburg's The Cemetery does. S7 then counts its marks,
effects, and the camera beats that ease, so the camera moves under each sentence.

A rule is loosened, or a key moved, only after the fault is seen on the page, never to make
the checker pass. The 1,000 m fight reach in S5 is the long end of rifle-musket range. It was
set by Buford's cavalry on July 1, whose dismounted skirmish holds Heth's brigades at 700 to
900 m. The 800 m reach in R7 was set by two Gettysburg tablets: Kemper's stands 488 m from
Spangler Barn and Alexander's 714 m from the Peach Orchard, the ground their grade 2 rows name.

### When a clip grows

Re-rendering a sentence can make its clip longer than its slot. Move every later time in the
chapter at once rather than retyping them:

```bash
go run ./cmd/quality -scenes -shift picketts-charge:3=+600
```

This moves every time at or after sentence 3's start by 600 ms, route towns and the far place's
window among them, and the chapter's end with them, then checks the scene again. A negative amount moves them earlier. Look at the chapter
again afterward.

## War narratives

A war narrative is a JSON entry in `data/wars.json` keyed by the
canonical war name (matching `battles.war`).

```json
{
  "World War II": {
    "outcome": "Unconditional surrender of Germany at Reims and Karlshorst.",
    "aftermath": "...one paragraph...",
    "keyTerms": "Capitulation",
    "notable": ["Nuremberg trials", "United Nations founded"],
    "humanDeaths": 75000000,
    "deathsLow": 70000000,
    "deathsHigh": 85000000,
    "deathsNote": "Combatant and civilian deaths from all causes.",
    "deathsSource": "Range across commonly cited scholarly estimates",
    "startYear": 1931,
    "endYear": 1945,
    "parent": ""
  }
}
```

| Field&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Type | Meaning |
| --- | --- | --- |
| `outcome`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | string | One-sentence "how it ended." |
| `aftermath`&nbsp;&nbsp;&nbsp; | string | One-paragraph consequences. |
| `keyTerms`&nbsp;&nbsp;&nbsp;&nbsp; | string | Treaty / surrender / armistice name. |
| `notable`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | string[] | 1-3 notable outcomes. |
| `humanDeaths`&nbsp;&nbsp; | int | Curated point estimate of total deaths (civilians + military + famine + genocide). Preferred over the battle-sum casualties. Always rendered as an estimate. |
| `deathsLow`&nbsp;&nbsp;&nbsp; | int | Low end of the published range of death estimates. Optional. |
| `deathsHigh`&nbsp;&nbsp;&nbsp; | int | High end of the published range. When both ends are set the UI shows the range instead of the single figure. |
| `deathsNote`&nbsp;&nbsp;&nbsp; | string | What the figure includes (combatants, civilians, famine, disease, genocide). Sources disagree mostly because they count different things. |
| `deathsSource`&nbsp; | string | Attribution for the death figure itself. |
| `startYear`&nbsp;&nbsp;&nbsp; | int | Curated start year. Overrides the earliest battle year for display. |
| `endYear`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | int | Curated end year. |
| `parent`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | string | Parent war name (e.g. "World War II" for theater entries). Empty for top-level wars. |
| `aliases`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | string[] | Other names rows carry for this war. Cleanse files those rows under the key, in any letter case. An alias may not be another key or another entry's alias. |
| `sources`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | object[] | The articles the text was written from, each `{title, revision, fetched}`: the English Wikipedia title, the revision id read, and the `YYYY-MM-DD` day it was read. Required for a war that started in 2022 or later or that has a start year and no end year. |

An open or recent war is written from the live article, never from
memory, and `-validate` refuses one without `sources`. Its outcome
names the month it was read ("Ongoing as of November 2026"), never a
season such as "late 2025".

`humanDeaths` is authoritative when present. The UI shows it directly
and the rolled-up war total uses it instead of summing children. This
is how WW2 reads ~75M (including the Holocaust and famine) rather than
the catalog-derived ~20M battle-only sum. Every death figure renders as
an estimate: ranges show where published estimates disagree, and totals
that mix curated figures with battle-record sums are marked as such.

## Territory snapshots

Territory snapshots live in TypeScript:
`web/src/data/territory-snapshots.ts`. Each war has a list of dated
snapshots. Each snapshot is a map of owner key → list of country names.

```ts
{
  war: 'World War II',
  snapshots: [
    {
      year: 1940.5,                       // decimal year, June 1940
      label: 'June 1940: Fall of France',
      control: {
        'nazi-germany': ['Germany', 'France', 'Belgium', ...],
        'ussr': ['Russia', 'Ukraine', ...],
        'uk': ['United Kingdom', 'Canada', ...],
        // ...
      },
    },
    // more snapshots, sorted by year ascending
  ],
}
```

Country names must match world-atlas TopoJSON `properties.name`. Aliases
("United States" vs "United States of America") are handled by
`COUNTRY_NAME_ALIASES`.

Owner keys map to colors in `OWNER_COLORS` and labels in `OWNER_LABELS`.
Add new keys to both maps when introducing a new faction.

## Faction colors

The faction palette lives in `web/src/data/faction-palette.ts`. Iconic
faction colors are keyed by `ColorKey`:

| Key&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Hex | Use for |
| --- | --- | --- |
| `nazi-black`&nbsp;&nbsp; | `#1f1f1f` | Nazi factions (in arrows. Territory uses feldgrau) |
| `soviet-red`&nbsp;&nbsp; | `#dc2626` | USSR / Red Army |
| `imperial-japan`&nbsp;&nbsp; | `#9b1c1c` | Imperial Japanese forces |
| `fascist-italy`&nbsp;&nbsp; | `#16732b` | Mussolini's Italy |
| `us-blue`&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | `#1d4ed8` | US modern |
| `royal-navy`&nbsp;&nbsp; | `#1e3a8a` | UK / Commonwealth |
| `union-blue`&nbsp;&nbsp; | `#1e3a8a` | ACW Union |
| `confederate-gray`&nbsp;&nbsp; | `#6b7280` | ACW Confederate |
| `roman-crimson`&nbsp;&nbsp; | `#b91c1c` | Romans |
| `carthage-purple`&nbsp;&nbsp; | `#6b21a8` | Carthage |
| `mongol-amber`&nbsp;&nbsp; | `#b45309` | Mongols |
| ...&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | ... | (See faction-palette.ts for the full list.) |

Auto-detection runs against the side display string. To override,
set `factionAColorKey` or `factionBColorKey` on the replay entry.

## Quality tiers

| Tier&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Source | What it looks like |
| --- | --- | --- |
| **S**&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Hand-authored phase replay + verified facts | "Tactical reconstruction" badge, full cinematic |
| **A**&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Hand-verified facts, schematic replay | "Schematic replay" amber badge |
| **B**&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Imported, plausible metadata | Dossier-only, never auto-cinematic |
| **C**&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Imported with thin / broken metadata | Search-only |

The cinematic plays only S. Promote a battle from A → S by writing a
phase replay for it.

## Workflow tips

- Edit `phases.json` in your editor. Save. Reload browser. The server
  picks up the change within 1s.
- Test phase timing by watching the replay end-to-end. The chapter card
  flash should land in the first ~1.5s, the bulk of the action in the
  middle, the punch in the last second.
- Avoid more than 7 movements per phase. The eye loses track.
- Match faction names to known patterns so auto-detection picks the
  right palette. "Wehrmacht" auto-detects to nazi-black; "German Army
  Group A" also does. Spelled wrong → fallback to positional red/blue.
- For multi-battle campaigns (Stalingrad, Normandy), prefer ~10 phases
  of 7-9 seconds each over 5 phases of 15 seconds. The chapter card
  cadence is the campaign's heartbeat.
