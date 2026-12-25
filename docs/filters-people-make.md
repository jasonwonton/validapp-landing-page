# Filters people make, in the browser

Wear, find and make filters in the chat camera, as the iPhone app does. All of
it loads on demand and stays hidden unless the server's /config says
`enable_web_make_a_filter: true` (and the app's own switches:
`camera_filter_create_enabled`, `camera_filter_directory_enabled`,
`camera_filter_directory_search_enabled`, `camera_filter_yours_enabled`).

## Files

| File | What it does |
|---|---|
| `app/filters/api.js` | every server call; `filtersAPI({ api, demoMode })` |
| `app/filters/model.js` | a saved filter, what this browser can draw, `lensFor(filter)` |
| `app/filters/demo.js`, `demo-art.js` | the demo's pretend server and drawings (`?filters=1`) |
| `app/filters/art.js`, `render.js`, `head-warp.js`, `parts.js`, `symbols.js`, `made-face.js` | reading a drawing and putting it on the face |
| `app/filters/gl-picture.js`, `face-mesh.js`, `face-paint.js` | the look of the whole picture, and what is painted on or done to the face |
| `app/filters/person-finder.js`, `person-asset.js` | who is in the picture, for what goes behind them; its worker is `scripts/lenses/person-worker.js` |
| `app/lenses/made-filters.js` | a made filter as one of the camera's lenses |
| `app/filters/create.js`, `create.css`, `create-*.js`, `job.js`, `tries.js`, `picture.js` | Make a Filter: its sheet, its questions, the bar over the camera, what is kept of an unfinished one |
| `app/filters/index.js` | what the chat camera opens and counts, for the account signed in; the only file `chat/index.js` loads |
| `app/filters/explore.js`, `explore.css`, `page.js`, `yours.js` | Explore, a filter's page, Yours |
| `app/filters/share.js`, `story-card.js`, `link.js`, `usage.js` | sending a filter, or a photo taken with one, to chats; its card for a story; its link; how filters are used |
| `app/filters/photo-actions.js` | the review of a photo taken with a made filter |

## How the parts meet

The live camera (`createLiveCamera`) has one `filters` object:

    camera.filters.wear(filter)      Promise<boolean>: true once it is on the picture; false when it can't be
    camera.filters.worn              the filter now on, or null
    camera.filters.preview(filter)   shows an unsaved version (the editor); null puts the worn one back
    camera.filters.subscribe(fn)     called when the worn filter changes; returns a function that stops it

As on the iPhone, the row of lenses starts with Make a Filter and Explore, and
holds only the worn filter of these; a person's own filters are in Explore,
under Yours.

Each screen is one function that opens it over the camera and gives back
`{ close() }`. `context` is the same object for all of them:

    { host, api, camera, userId, getConfig, demoMode, toast, haptic, chatAPI, usage, openProfile, onUpgrade, onShare }
    host   the element the sheet goes in (inside the camera's dialog)
    api    app/filters/api.js's client, already made
    chatAPI, usage, openProfile, onUpgrade, onShare: see app/filters/index.js, which makes it

    openCreate(context, { worn, onMade(filter), onExplore })
    openExplore(context, { tab, onMake, onWear(filter) })
    openFilterPage(context, { filterId | token, from, onWear(filter) })

A filter that comes from outside the camera (a link, "your filter is ready", a
post's "Made with") opens it with `openCamera({ filter: { token } | { id, mine } })`
in app.js; it goes on once the camera runs.

A filter this browser can't draw (`unsupported(filter)`) is never offered and
never shown half drawn.

Words come from the iPhone app exactly. Nothing here sends a person's camera
picture anywhere: only typed words, and a picture they chose, are sent.

## What a browser says it can draw

`X-Camera-Filter-Draws` goes with every call: the list `DRAWS` in `model.js`.
The server leaves out filters that use any other kind, and never makes one.
`kindsIn(recipe)` names the kinds a recipe uses, with the same words as the
server's `camera_filter_draws.py`. Adding a kind: write its drawing, then add
its word to `DRAWS`.
