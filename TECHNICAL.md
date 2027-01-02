# Technical background

This document holds the technical background behind the custom-ui features described in the [README](README.md). You do not need it to use custom-ui; it is here for those who want to know exactly what happens under the hood.

## Template dependencies

Templates read the raw attributes of their own entity. Reads of other entities' templated attributes resolve on demand through either `entities` or `hass.states`, without a fixed number of evaluation passes or a recursive call stack. A template returning `null` leaves the original attribute unchanged.

For circular dependencies, roots are evaluated in entity-ID order. Only a read back to an entity already being evaluated sees that entity's raw state; other reads see the derived state. This makes the fallback deterministic, not a fixed-point evaluation of the cycle.

A template interrupted by an unresolved dependency is evaluated again once that dependency is ready. Templates should compute values without side effects; completed attributes are not repeated within the batch.

## Media-source resolution

Home Assistant serves files from the media share (`/media`) through short-lived, signed URLs (`/media/local/...?authSig=...`). This is different from the `/www` folder, which is served via `/local/` URLs [without authentication](https://www.home-assistant.io/integrations/http/#hosting-files): in the HA documentation's own words, those files "aren't protected by the Home Assistant authentication" and can be accessed by anybody with the URL. The media share, on the other hand, is private, which is why a `media-source://` URI is not a fetchable URL on its own: the file lives on the authenticated media share, so any consumer (the HA media browser, the picture card, UIX background spark, ...) must resolve and sign it first.

When a custom-ui `templates` attribute returns a `media-source://` string, custom-ui:

1. resolves it via the authenticated HA WebSocket command `media_source/resolve_media`, so the browser never performs an unauthenticated fetch;
2. substitutes the resolved signed URL into the templated attribute in the frontend's copy of the state, so cards can render it;
3. caches the signed URL for 23 hours (Home Assistant signs media content URLs for 24 hours, `CONTENT_AUTH_EXPIRY_TIME`), refreshing a little before the signature expires, so the attribute value stays stable and the browser does not reload the image on every state update;
4. re-evaluates the derived state view through `_refreshTemplates` when a resolved URL actually changes, so templates update without an update loop.

The cache is keyed by the exact string a template returned. A template that embeds a changing value (a state, a timestamp, ...) produces a new key, and therefore one `resolve_media` call, on every state update; the cache is capped at 500 entries with a one-time console warning, so such a template becomes visible instead of silently flooding the WebSocket log. A failing URI is negatively cached and retried at most once per 5 minutes (bounded at 200 entries). The signed URL and its `authSig` are never logged, not even with debug enabled.

The resolver only processes values returned by custom-ui templates. It does not automatically resolve a raw `entity_picture` set by a core template entity's `picture:` option or by `homeassistant: customize:`; those raw URIs require a frontend consumer that supports media-source resolution itself.

### Safe and unsafe ways to set a URI

- **Safe:** display entities that carry a `media-source://` picture with elements that support media-source resolution themselves (the [Media Browser](https://www.home-assistant.io/dashboards/media-browser/), the [picture card](https://www.home-assistant.io/dashboards/picture/)), or let custom-ui do the resolving by returning the `media-source://` URI from a `templates.entity_picture` customization.

  For example, a [template sensor](https://www.home-assistant.io/integrations/template/#picture) entity that uses a media-source `picture:` is displayed correctly in a [picture-entity card](https://www.home-assistant.io/dashboards/picture-entity/), or a [picture card](https://www.home-assistant.io/dashboards/picture/), but not in an [entities card](https://www.home-assistant.io/dashboards/entities/), a [glance card](https://www.home-assistant.io/dashboards/glance/), or the more-info dialog on that entity.

  Using the custom-ui customization makes that happen: the `templates` customization resolves the `media-source://` URI into a signed URL that any card, and the more-info dialog, can display.
- **Unsafe:** a static `entity_picture:` under `homeassistant: customize:` displayed by a stock element that does not understand it. The browser fetches the URI as a plain image, the request is unauthenticated, and Home Assistant can count each fetch as a failed login attempt, which can trip `ip_ban_enabled` and ban your own IP (see the [IP filtering and banning docs](https://www.home-assistant.io/integrations/http/#ip-filtering-and-banning)).

## Signature redaction

Signature redaction is **opt-in and disabled by default**. To enable it in a specific browser, run this in the browser console and then reload:

```js
localStorage.setItem("customUiSignatureFilter", "true");
```

To disable it, run `localStorage.removeItem("customUiSignatureFilter")` and reload.

When enabled, a URL query string carrying `authSig=` or `signature=` in ordinary rendered text on the Tools -> States page or in normal more-info Details is cut from the displayed text, so a signed media URL renders as its plain path (`/media/local/x.png?authSig=...` -> `/media/local/x.png`). When disabled, Tools -> States/full-document signature scans and non-dialog shadow-root observation are skipped; the observation needed for more-info template hiding remains.

This is display masking only:

- `hass.states` is never modified; cards and entity pictures keep working with the full signed URLs.
- Raw `{}` YAML/CodeMirror views and editable fields are never rewritten. Raw `{}` therefore remains fully raw, and saving an editable state keeps the real value. Leaving CodeMirror untouched also avoids editor rerender loops.
- Home Assistant's Copy buttons read the original value, so copied text can still contain a signature; treat it as sensitive.
- Anything that re-exports attributes over the API still carries signatures.

More-info hiding of the custom-ui bookkeeping attribute `templates` is **always enabled in normal rendered Details**, independently of the signature-redaction option. Tools -> States and raw `{}` YAML views retain the full raw data, including `templates` and signatures. Copy operations and API exports can also retain full signatures; with signature redaction disabled, signatures remain visible in normal rendered views too.

## Debugging

`custom-ui.js` disables debug logs by default; the startup banner and warnings are still emitted. To see debug logs in a specific browser, open **Settings -> Tools -> Debug** (URL path `/config/tools/debug`) and turn on the request/response observation toggle. That sets `localStorage.debugConnection` in that browser only, which the resource reads on every update; no reload is needed for subsequent update logs.

With debug on you get:

- `[custom-ui] updates: N` — the templated-outputs-changed log. With many templated entities this is an expanded header group with the total, and one collapsed fold per domain (only when that domain has more than one changed entity; single-entity domains stay plain lines). A single change overall is one plain line. Domains are sorted by entity count, biggest first, and nothing is dropped: expanding a domain fold still lists every entity of that domain.

  ```
  ▼ [custom-ui] updates: 224
    ▶ scene (200)
    ▶ sensor (19)
    ▶ person (5)
  ```

  ```
  [custom-ui] updates: 1 (sensor.example_c)
  ```

### icon_color tracing

custom-ui only evaluates its own `templates` attributes (JavaScript, in the browser). `icon_color` from other sources arrives fully resolved: a [Template integration](https://www.home-assistant.io/integrations/template/#attributes) sensor computes it with Jinja on the backend, and a static `customize:` color never changes. custom-ui therefore cannot log an "evaluation" for those, but it traces what the icon hooks actually react to: value arrivals and value changes. Under debug you get:

- `[custom-ui] icon_color entities (N)` — a one-time inventory, collapsed fold listing every entity that carries `icon_color`, from any source. Most entities appear in the first states payload; each entity is listed only once.

  ```
  ▼ [custom-ui] icon_color entities (14)
    sensor.a, sensor.b, ...
  ```

- `[custom-ui] icon_color updates: N` — actual value changes, in the same style as the updates log (single change = one plain line, multiple = a group):

  ```
  [custom-ui] icon_color updates: 1 (sensor.my_test: red -> gold)
  ```

  A static `customize:` color never appears here: its value never changes, so the updates log is reserved for dynamic sources by construction. A Template integration attribute appears whenever its Jinja re-evaluates server-side; a custom-ui templated color appears whenever its template output changes. An entity losing its `icon_color` is logged as a change to `unset`. Tracing is as light as the other debug logs: only the incoming state payload is scanned, and templated recolorings are recorded alongside the template engine's own change detection. Tracing keeps no state of its own: a first sighting is an entity with no previous applied state (an entity removed and re-added is inventoried again). Because entities that predate the hook already have previous states, the first debug-enabled update instead runs a one-time full scan to seed the inventory; afterwards only the incoming payload is visited.

- `[custom-ui] resolved <uri> (<mime_type>)` for every `media-source://` URI the frontend resolves, `[custom-ui] could not resolve media-source ...` warnings on failure, and a warning once over 500 distinct media-source URIs have been resolved.
- `[custom-ui] filtered view: X signature(s), Y attribute row(s)` whenever the Tools -> States / more-info filter rewrites a view, and `[custom-ui] filter skipped a node:` / `[custom-ui] fallback sweep skipped:` warnings if a node could not be handled.

Turn the toggle off to stop debug logs. With debug on, the HA frontend itself logs the full signed URLs, which is the supported way to inspect them during troubleshooting. The signed URLs and their signatures are never part of custom-ui's own debug output.
