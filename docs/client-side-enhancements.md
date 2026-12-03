# Client-side enhancements

Status: implemented in the TV client; not part of the Jellyfin API.

This document covers viewing-state features the client derives or stores locally
because Jellyfin has no matching server concept. [jellyfin-api.md](jellyfin-api.md)
remains the server contract. Each section ends with what would change if the
feature moved upstream.

The short version:

| Enhancement | Current status | Natural upstream replacement |
|---|---|---|
| **Your shows** | Derived from Next Up, playback history and virtual episodes | A series-level watching endpoint that returns the next episode and its state |
| **Stopped watching** | Local, per-account `watching.json` | A per-user stopped/abandoned flag on series and movie user data |
| **Missing/upcoming next** | Client compares the furthest watched episode with virtual episodes | The server reports `next` as playable, missing or upcoming |

## Why this lives outside the API notes

- These are product behaviours, not server facts. A future Jellyfin release can
  replace them.
- They must never fabricate watch history. Hiding a show or movie never marks an
  episode played and never clears `PlaybackPositionTicks`.
- They are account-local and device-local. That is a limitation to remove, not a
  goal to keep.

## 1. Your shows

A series-level shelf for shows the viewer is actively watching.

### Definition

A series is on the shelf while all of these are true:

1. The viewer has started it: at least one finished or in-progress episode is
   recorded for the account.
2. An episode exists **after the furthest watched episode** in series order.
   That episode may be:
   - playable now,
   - missing from the library, or
   - not aired yet.
3. The viewer has not stopped the series locally.

Consequences:

- Mid-series with a playable next episode: appears, labelled `Next: S2E04` or
  `Continue: S2E04` when that episode has a resume point.
- Caught up, next season announced as virtual episodes: appears, labelled
  `Upcoming: S3E01 - Airs 5 Dec`.
- Caught up, an aired episode's file is missing: appears, labelled
  `Missing: S2E05 - Air Date 5 Dec`.
- Finished with no later episode: absent.
- Only an earlier gap (a missing episode before the furthest watched one):
  absent. It is not "next".
- Never started, even with announced episodes: absent.

### Derivation

The shelf needs three sources:

1. **Next Up** for the playable next episode and in-progress episodes. The
   server already orders it by most recently watched.
2. **Playback history** for the furthest watched episode and the ordering
   timestamp.
3. **Virtual episodes** for announced and missing episodes. They are not
   playable, but an episode after the furthest watched one keeps the show on the
   shelf.

```
GET /Shows/NextUp?limit=24&enableUserData=true&enableImages=true
    &imageTypeLimit=1&enableResumable=true

GET /Items?recursive=true&includeItemTypes=Episode&sortBy=DatePlayed
    &sortOrder=Descending&limit=5000&enableUserData=true

GET /Items?recursive=true&includeItemTypes=Episode&locationTypes=Virtual
    &enableUserData=true&enableImages=true&limit=500&startIndex=<page>
```

Read the virtual episodes in pages and keep the complete list for five minutes.
Do not impose one global missing/upcoming cap: a missing episode from a show the
viewer is watching can otherwise be crowded out by newer virtual episodes from
other shows.

Then resolve the series behind the entries in one read:

```
GET /Items?ids=<series ids>&enableUserData=true&enableImages=true
```

Rules:

- The **furthest** watched episode wins over the most recently rewatched one, so
  rewatching an early episode does not move the "next" point backwards.
- Episode order is `ParentIndexNumber`/`IndexNumber`. Premiere dates break ties
  or fill in missing numbers.
- A playable Next Up episode always wins over a virtual episode further out.
- The virtual episode nearest after the furthest watched one supplies the label:
  a future air date is `Upcoming`, an aired virtual item is `Missing`.
- Series cards use the series poster, whole-show progress and unplayed count.
  A caught-up show with an upcoming or missing episode is **not** marked watched
  for this shelf, even if Jellyfin reports all available files as played.
- The shelf is capped at 40 after applying the sorting rules below.
- A stopped series is removed before the cap.

### Sorting

Settings → Home & menus → **Your shows** stores a precedence list. The sorter compares
two entries with the first active rule; if that rule ties, it moves to the next.
The rules are:

| Rule | Direction |
|---|---|
| **Has an episode ready now** | Playable next/in-progress episodes before missing or upcoming ones |
| **Last watched episode** | Most recent `UserData.LastPlayedDate` first |
| **Episode in progress** | A resumable episode before everything else |
| **Next episode air date** | Ready-now first, then the soonest missing/upcoming air date |
| **Title** | A–Z |

The default precedence is **Has an episode ready now**, then **Last watched
episode**. A viewer can reorder the five rows, turn any of them off, or turn all
of them off (then the shelf falls back to title order). The active list is
applied before the 40-card cap, so changing precedence can change which shows fit
on the shelf.

Known limits:

- Playback history is read in a 5,000-episode window and cached for five minutes.
  A show whose last episode was watched outside that window does not return on
  its own; playing it again brings it back.
- Virtual episodes are read in pages and the complete list is cached for five
  minutes. A very large missing backlog can make the first Home read longer; the
  Upcoming episodes row still shows the nearest unaired items.
- The derivation depends on the server's metadata. If an announced or missing
  episode has no virtual item, the client has nothing to compare.

### Local state

None beyond the stopped list in section 2. The shelf is derived on every Home
read, so it needs no migration when episodes are added or removed.

### Upstream proposal

The missing server concept is a series-level watching state. A single endpoint
could return one entry per started series:

```ts
interface WatchingSeries {
  seriesId: string
  lastPlayedDate: string | null
  nextEpisodeId: string | null
  nextEpisodeState: 'playable' | 'missing' | 'upcoming'
  nextEpisodePremiereDate: string | null
  unplayedItemCount: number | null
}
```

That would remove the three extra reads, make the definition uniform across
clients, and let official clients agree on what "caught up with an upcoming
episode" means. `UserData.WatchingState` or a similar field could carry the
stopped flag across devices as well.

The server would need to decide two details:

- Whether `UserData.Played` on a series counts virtual episodes. For this shelf,
  "watched everything available" and "finished the show" are different states.
- Whether announced episodes with no file belong in `NextUp` or in a separate
  `nextEpisodeState` field. The client currently compares virtual items itself.

## 2. Stopped watching

A local, explicit "I am not watching this anymore" for a series or movie.

### Behaviour

- **Series:** **Stop watching** removes the show from Your shows and its episodes
  from Continue watching, Next up and Upcoming.
- **Movie:** **Abandon watching** removes the movie from Continue watching but
  leaves `PlaybackPositionTicks` untouched. Resume still works if the movie is
  opened again.
- **Restore:** **Add to Your shows** / **Add to Continue watching**, or Manage
  Home → Stopped watching → Restore, brings the item back.
- **Play again:** starting playback of a stopped series or movie clears the stop
  automatically. Playing the movie again with progress still on the server puts
  it back in Continue watching.
- Browse, Search, Favourites and Recently added are not filtered. A stopped item
  is still discoverable.
- No server write and no watched mark.

### Storage

`watching.json` in the app's `userData` directory:

```json
{
  "version": 1,
  "accounts": {
    "<serverId>:<userId>": [
      {
        "id": "<item or series id>",
        "kind": "series",
        "title": "Example Show",
        "stoppedAt": 1730000000000
      }
    ]
  }
}
```

- Scoped by server and user. Another account never sees the list.
- Max 500 entries per account; atomic write with mode `0600`.
- Titles are stored only for the restore list. No tokens or media URLs.
- Entries written before movies were supported have no `kind` and are read as
  series.
- Not cleared on sign-out: it is a preference, not a cache. Signing in again as
  the same account keeps it.
- Device-local. A different TV or the Jellyfin web UI does not know.

### UI

- Series detail: **Stop watching** / **Add to Your shows**.
- Movie detail: **Abandon watching** / **Add to Continue watching**. The movie
  action is shown only when it has a resume point or is already stopped.
- Settings → Home & menus → **Stopped** lists both kinds with a Series/Movie
  pill and a Restore button. Focus moves to the next restore button after a
  restore.

### Upstream proposal

Jellyfin already stores per-user item state. A small addition would carry this
across clients:

- `UserData.WatchingState: 'active' | 'stopped'` (or a `Dropped` boolean) on
  series and movie user data.
- Stopped items are excluded from Continue/Next Up/series-watching queries but
  keep `PlaybackPositionTicks`, `PlayCount`, `Played` and `LastPlayedDate`.
- Starting playback clears the state server-side.
- A `StoppedItems` query or a filter on the existing queries lets every client
  show the same restore list.

This is a preference, not a watch-history change. It should be reversible and
should never mark episodes played.

## 3. What the shelves show

| Item state | Continue watching | Next up | Your shows |
|---|---|---|---|
| Movie in progress | yes | — | — |
| Movie watched to the end | no | — | — |
| Movie abandoned | no | — | — |
| Series with a playable next episode | its current episode if resumable | yes | yes |
| Series caught up, next episode upcoming | no | no | yes, `Upcoming` |
| Series caught up, next episode missing | no | no | yes, `Missing` |
| Series finished, no later episode | no | no | no |
| Series stopped | no | no | no |

Stopped items stay in Browse, Search, Favourites and Recently added.

## 4. Suggested upstream order

1. **Series-level watching endpoint.** It has the clearest user story and fixes
   the "caught up but an episode is coming" gap for every client.
2. **Stopped/abandoned user-data flag.** It removes the device-local store and
   makes the behaviour consistent across TV, web and mobile.
3. **Server-side `next` state.** Have the server say whether the next episode is
   playable, missing or upcoming instead of each client comparing virtual items.

## 5. How to propose it

- Use the three concrete user stories: caught up with an announced season;
  caught up with a missing file after the last watched episode; abandoned movie
  that should keep its progress but leave Continue watching.
- Keep the local implementation as a fallback for servers without the new field.
  Do not make the client require a new server version.
- Say explicitly that the request must not fabricate watch history. Hiding an
  item is not the same as marking it watched.
- Treat the schema sketches above as examples. Naming and exact shape belong to
  the server maintainers.
