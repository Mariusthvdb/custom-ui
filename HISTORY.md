## History
Since Home Assistant saw version 110.+, 
[icon handling in state-badge](https://github.com/home-assistant/frontend/issues/5892#issuecomment-630872617) 
has changed, causing the 
[original custom-ui](https://github.com/andrey-git/home-assistant-custom-ui) by @andrey-git to no 
longer be fully functional. 

The loss of `icon_color` would be a major pain, and reason enough to hold off updating Home 
Assistant until I would be able to globally colorize my icons again.

Second to that, it was announced that the `extra_html_url` config option was soon to be
[deprecated and removed](https://github.com/home-assistant/frontend/issues/6028). So things had to 
change.

I rang [the alarmbell](https://github.com/home-assistant/frontend/issues/5892) on this, and the 
core Dev team (thanks Bram and Thomas) helped me transform the 'old' state-card-custom-ui.html 
import into a modern JS version. 

This adapted version makes it compatible again with HA 110+.

## No more States, Lovelace it is
Note that this adapted version doesn't hold all options of the original custom-ui. Since that was 
designed for Home Assistant States, and we now live in Lovelace, many of these options are no longer 
supported or used. These are now 'carved out' of custom-ui. Per-entity-theming for one was a major 
feature now defunct. As are all other features specifically used in the state-cards. 
Like `show_last_changed`. We all know how to do that easily in Lovelace now.

### More-info
Coming from the original custom-ui, you may have used the 
[Customizer companion](https://github.com/andrey-git/home-assistant-customizer) too. We used that 
to hide stuff from the `more-info` windows. This was useful, because we could also hide the 
templates we set in custom-ui. However, current Lovelace broke customizer, resulting in:

<img width="199" alt="templates-in-more-info" src="https://user-images.githubusercontent.com/812265/163999169-76d5c984-1a1c-4b19-a035-4293a9bb7d50.png">

@CAB426 has changed custom-ui.js, so it again allows us to hide attributes in `more-info`, and even 
better, we can now do so using custom-ui.js only.

More-info with `hide_attributes`:

<img width="199" alt="hidden-templates-more-info" src="https://user-images.githubusercontent.com/812265/163999236-e269b90f-92a0-48d6-b3bc-408f4ce35d01.png">

HA 2021.6 changed frontend representation of more-info attributes once again, and custom-ui updated 
to follow that. Thank you @spacegaier and Bram for helping out!

## Websocket update / HA 2022.4
As of Home Assistant 
[2022.4](https://www.home-assistant.io/blog/2022/04/06/release-20224/#frontend-ui-performance), 
the frontend will change and has 
[another way](https://github.com/home-assistant/frontend/pull/12016) of handling 
[Websockets](https://github.com/home-assistant/core/pull/67891). This heavily impacts custom-ui. 
As of then state changes are no longer followed, but entities are subscribed to. Checkout 
[Paulus's explanation](https://youtu.be/wOrJUWYYWdY?t=4862) in the 2022.4 release party on the 
matter.

For custom-ui this means the templates we use are no longer immediately executed, but need a view 
reload. Which obviously makes many templates useless, especially the ones that set an icon on state 
change (on/off...) or where a signal color was used as the indication of an alert color.

I did file an [issue](https://github.com/home-assistant/frontend/issues/12115) but fear that won't 
help a lot, as using custom-ui is on our own, and not a core HA project.
[@bratanon](https://github.com/bratanon) joined and he made the original minimized code more 
readable, and we have released a new and 2022.4 ready version.

## Templating `state` no longer supported
As of HA 2022.4, templating `state:` is no longer supported in custom-ui. We now show users a warning 
in the console if using the none supported `state:` templating. This means the actual entity state itself can no longer be customized.

```yaml
# !!! THIS DOES NOT WORK ANYMORE AND WILL SHOW A WARNING !!!
templates:
   state: if (state === 'home') return 'Online'; return 'Offline';
```

Using `state` **IN** the condition **WILL WORK** as that is core custom-ui functionality. 
```yaml
# This is STILL VALID
templates:
   icon_color: if (state === 'home') return 'blue'; return 'red';
```
**Note the "keys" (state, icon_color) differs.**

Other templating still works the same.

## 2026: `custom-ui.js` is the 2026 build again
As of release 20261203-b, the 2026 engine lives in `custom-ui.js` at the repo root again, and the
Marketplace serves it directly (`hacs.json` → `filename: custom-ui.js`, minimum HA 2026.1).
The previous files moved to `legacy/` (`legacy/custom-ui.js`, `legacy/custom-ui-legacy.js`,
`legacy/custom-attributes-templates.js`) for manual installs on older HA versions.

## 2026-12-16 — beta 20261216-beta: media-source templates

Template attributes (for example `entity_picture`) can now return a `media-source://` URI, such as
`media-source://media_source/local/room.jpg`. custom-ui resolves it to a signed
`/media/...?authSig=...` URL via the `media_source/resolve_media` WebSocket command, substitutes
the signed URL into the attribute, and re-applies the templates once resolution completes.

- Signed URLs are cached for 23 hours (Home Assistant signs media URLs for 24 hours), so images do
  not reload on every state update.
- Signed URLs and their `authSig` are never written to the debug log.
- Security: Home Assistant serves the `www` folder at `/local/` **without a login** — anyone who
  can reach your Home Assistant and knows or guesses a filename can download the file. Files in the
  `/media` share, in contrast, are only available to logged-in users and are exposed through
  short-lived signed URLs
  ([HA docs: Local media](https://www.home-assistant.io/integrations/media_source/#local-media)).
  Prefer `media-source://media_source/local/...` over `/local/...` for anything that should not be
  publicly accessible.

## 2026-12-16/17 — beta 20261217-beta4: resolution hardening

- In-flight `media_source/resolve_media` calls are deduplicated per URI, and the state re-apply
  after an asynchronous resolution only fires when the signed URL actually changed, so a
  resolution can never loop.
- A new states object is only emitted when a computed template attribute actually changed, so
  steady-state updates stay a no-op.
- The signed-URL cache is capped (oldest entry evicted past 500) with a one-time warning when a
  template keeps producing new `media-source://` URIs: the cache is keyed by the exact returned
  string, so a template embedding a changing value would otherwise send one WebSocket resolve
  per state update.
- Failed resolutions are negatively cached for 5 minutes per URI, so a broken
  `media-source://` URI is not re-requested on every state update (bounded to 200 entries).

### Note on HA debug-mode logging

With HA debug mode on (Settings > Tools > Debug, the `debugConnection` localStorage key), the HA
frontend logs every WebSocket frame it sends and receives (`Sent #N` / `Received #N`). On busy
views — e.g. the persons view with frequently updating device trackers — this floods the console
with thousands of lines. That logging is HA's own and independent of custom-ui: clearing templates
does not change it. custom-ui sends at most one `media_source/resolve_media` call per distinct
URI per 23 hours and never logs signed URLs or their `authSig`. Leave the debug toggle off unless
actively debugging; when you need it, filter the console (e.g. on `resolve_media`).
