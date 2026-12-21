## History

> This document is the project's history, newest first. It describes features as they were at the time; some of them (for example `hide_attributes`) no longer exist in the current build. For today's feature set, see the [README](README.md) and the [technical background](TECHNICAL.md).

## 2026-12-21 — release 20261221: secure media_source pictures, signature filtering, clean more-info

Highlights of the 2026.12 development cycle, built up through the December betas and released as one:

- **Secure pictures from the media share:** template attributes (for example `entity_picture`) can return a `media-source://` URI. custom-ui resolves it to a signed `/media/...?authSig=...` URL via the `media_source/resolve_media` WebSocket command, substitutes the signed URL into the attribute and re-applies the templates once resolution completes. Signed URLs are cached for 23 hours (HA signs for 24), in-flight resolutions are deduplicated per URI and can never loop, a churn cap warns when a template keeps producing new URIs, and failed resolutions are negatively cached for 5 minutes.
- **Signature filtering:** `authSig=`/`signature=` query strings are masked in Tools -> States and in more-info dialogs. Display-only: editable fields are never rewritten and `hass.states` is untouched.
- **Clean more-info:** the custom-ui `templates` bookkeeping attribute is hidden entirely from more-info dialogs; raw data stays available in Tools -> States.
- **Debug logging:** the templated-outputs-changed log prints as an expanded group with per-domain collapsed folds (single changes stay one plain line), and the instructions target the current frontend debug toggle (Settings > Tools > Debug).
- **Documentation split:** the README is the plain-language user guide; the new TECHNICAL.md holds the technical background (resolution internals, safe and unsafe ways to set a URI, redaction mechanics, full debug log reference).

Security context: Home Assistant serves the `/www` folder at `/local/` **without a login** — anyone who can reach your Home Assistant and knows or guesses a filename can download the file ([HA docs: Hosting files](https://www.home-assistant.io/integrations/http/#hosting-files)). The media share (`/media`), in contrast, is private and served through short-lived signed URLs. Prefer `media-source://media_source/local/...` over `/local/...` for anything that should not be publicly accessible.

## 2026-12-03 — release 20261203-b: the 2026 engine

The 2026 engine lives in `custom-ui.js` at the repo root again, and the Marketplace serves it directly (`hacs.json` → `filename: custom-ui.js`, minimum HA 2026.1). The previous files moved to `legacy/` (`legacy/custom-ui.js`, `legacy/custom-ui-legacy.js`, `legacy/custom-attributes-templates.js`) for manual installs on older HA versions.

## 2022-04 — HA 2022.4: websocket update

As of [HA 2022.4](https://www.home-assistant.io/blog/2022/04/06/release-20224/#frontend-ui-performance) the frontend [subscribes to entities](https://github.com/home-assistant/frontend/pull/12016) instead of following state changes, which heavily impacted custom-ui: templates were no longer executed immediately and needed a view reload. [Issue filed](https://github.com/home-assistant/frontend/issues/12115); [@bratanon](https://github.com/bratanon) made the minimized code readable again and we released a 2022.4-ready version.

From this version on, templating `state:` (customizing the entity state itself) is no longer supported and shows a console warning. Using `state` **in** a condition still works, that is core custom-ui functionality:

```yaml
# !!! THIS DOES NOT WORK ANYMORE AND WILL SHOW A WARNING !!!
templates:
   state: if (state === 'home') return 'Online'; return 'Offline';

# This is STILL VALID
templates:
   icon_color: if (state === 'home') return 'blue'; return 'red';
```

## 2021-06 — HA 2021.6: more-info representation changes

HA 2021.6 changed the frontend representation of more-info attributes once again, and custom-ui updated to follow that (thanks @spacegaier and Bram for helping out).

## 2020 — HA 110+: the fork

Since Home Assistant saw version 110.+, [icon handling in state-badge](https://github.com/home-assistant/frontend/issues/5892#issuecomment-630872617) has changed, causing the [original custom-ui](https://github.com/andrey-git/home-assistant-custom-ui) by @andrey-git to no longer be fully functional.

The loss of `icon_color` would be a major pain, and reason enough to hold off updating Home Assistant until I would be able to globally colorize my icons again.

Second to that, it was announced that the `extra_html_url` config option was soon to be [deprecated and removed](https://github.com/home-assistant/frontend/issues/6028). So things had to change.

I rang [the alarmbell](https://github.com/home-assistant/frontend/issues/5892) on this, and the core Dev team (thanks Bram and Thomas) helped me transform the 'old' state-card-custom-ui.html import into a modern JS version.

This adapted version makes it compatible again with HA 110+.

### No more States, Lovelace it is

This version does not hold all options of the original custom-ui: it was designed for the States UI, and in Lovelace many options are no longer supported or used. Per-entity theming, `show_last_changed` and similar state-card features were carved out; we all know how to do those in Lovelace now.

### More-info hiding (historical)

Coming from the original custom-ui, you may have used the [Customizer companion](https://github.com/andrey-git/home-assistant-customizer) to hide attributes from more-info. Current Lovelace broke customizer, resulting in:

<img width="199" alt="templates-in-more-info" src="https://user-images.githubusercontent.com/812265/163999169-76d5c984-1a1c-4b19-a035-4293a9bb7d50.png">

@CAB426 changed custom-ui.js so we could hide attributes in more-info using custom-ui.js alone (`hide_attributes`):

<img width="199" alt="hidden-templates-more-info" src="https://user-images.githubusercontent.com/812265/163999236-e269b90f-92a0-48d6-b3bc-408f4ce35d01.png">

**Note:** `hide_attributes` no longer exists in the current build. The modern way to a clean more-info is automatic: custom-ui hides its own `templates` bookkeeping attribute from more-info dialogs entirely (see the 20261221 release above). Raw data stays available in Tools -> States.
