# What is Custom-ui
[![Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=Mariusthvdb&repository=custom-ui&category=plugin)

![marketplace_badge](https://img.shields.io/badge/Marketplace-Default-blue?logo=homeassistantcommunitystore&logoColor=white)
[![GH-release](https://img.shields.io/github/v/release/Mariusthvdb/custom-ui.svg?style=flat-square)](https://github.com/Mariusthvdb/custom-ui/releases)
[![GH-downloads](https://img.shields.io/github/downloads/Mariusthvdb/custom-ui/total?style=flat-square)](https://github.com/Mariusthvdb/custom-ui/releases)
[![GH-last-commit](https://img.shields.io/github/last-commit/Mariusthvdb/custom-ui.svg?style=flat-square)](https://github.com/Mariusthvdb/custom-ui/commits/master)
[![GH-code-size](https://img.shields.io/github/languages/code-size/Mariusthvdb/custom-ui.svg?color=red&style=flat-square)](https://github.com/Mariusthvdb/custom-ui)

## Please read this before using custom-ui

Custom-ui was developed a long time ago, before Home Assistant introduced the modern Dashboard (Lovelace). Home Assistant has evolved significantly since then, so most users no longer need custom-ui.

[Theming](https://www.home-assistant.io/integrations/frontend/#defining-themes) and the use of [state-colors](https://www.home-assistant.io/integrations/frontend/#supported-theme-variables) in the Frontend have become very powerful and should be your first choice for customizing colors based on states.

If you need more, especially if you want to use templates, consider using [UIX](https://uix.lf.technology) by @dcapslock, which allows the user to modify almost anything in the Dashboard views (the Frontend).

Only as a last resort should you consider using custom-ui, and only in those cases where you need more power and control.

The Core development team consistently emphasizes keeping the state machine clean and warns against overloading it with (custom) attributes, especially templating those attributes. **The Home Assistant developers actively discourage frontend plugins like custom-ui**; if you want dashboard customization, prefer core features and [UIX](https://uix.lf.technology) by @dcapslock where possible. Use custom-ui only when nothing else covers your case.

**So, again, only use custom-ui if you know what you are doing and if no other option is available.**

______

We can 
[customize entities in core Home Assistant](https://www.home-assistant.io/docs/configuration/customizing-entities/). 
However, this is rather limited. Three of the most important features Custom-ui offers on top of the core customization are support for:

* **Templates**
* **icon_color** attribute.
* **Signed `media_source` URLs.** Several stock frontend elements cannot resolve `media-source://` URIs on their own. Custom-ui resolves URIs returned by its attribute templates through the authenticated frontend into signed URLs that entity pictures can render. Requests using expired or invalid signatures can count as failed login attempts and trigger IP banning when a login-attempt threshold is configured. See [What's new in the beta](#whats-new-in-the-beta-to-be-released).


We can use these features **globally** in our Home Assistant configuration and thus create extremely powerful yet 
very compact customizations. Check the [examples](EXAMPLES.md) how.

<img width="492" alt="icon-color" src="https://user-images.githubusercontent.com/33354141/168234088-ee5a5b11-0e68-49fd-b664-6e5a13c79fb0.png">

**Did you know...**: custom-ui facilitates setting a [Jinja template on custom attributes](EXAMPLES.md#did-you-know) in core integrations that allow setting a custom attribute.

--- 

## Installation


### Manual Installation

1. Download [custom-ui.js](https://raw.githubusercontent.com/Mariusthvdb/custom-ui/master/custom-ui.js) (raw file; the 2026 build, for HA 2026.1+ — use `legacy/custom-ui.js` on older versions)
2. Place the file in your `config/www` folder or any subfolders.
3. Include the card code in your `ui-lovelace-card.yaml`

   ```yaml
   title: Home
   resources:
     - url: /local/custom-ui.js
       type: module
   ```
or when using the UI, click 

<a href="https://my.home-assistant.io/redirect/lovelace_resources/" target="_blank"><img src="https://my.home-assistant.io/badges/lovelace_resources.svg" alt="Open your Home Assistant instance and show your Lovelace resources." /></a>

### Installation and tracking with the Marketplace

Since Home Assistant 2026.11, HACS is built in as the Marketplace (Settings > Marketplace); on older versions, install HACS first.

1. Add this repository as a custom repository in the Marketplace (menu > Custom repositories).
2. Search for `custom-ui` and add it.
3. Add the configuration to your `ui-lovelace.yaml`

   ```yaml
   resources:
     - url: /local/community/custom-ui/custom-ui.js
       type: module
   ```

4. Refresh home-assistant.

The Marketplace serves `custom-ui.js` (the 2026 build) and requires HA 2026.1 or newer (see `hacs.json`); on older HA versions this repository is not listed in the Marketplace — install `legacy/custom-ui.js` manually as described above.

## What's new in the beta (to be released)

The current beta introduces first-class support for Home Assistant's signed `media_source` URLs, together with a set of security- and clarity-focused display filters. These features are always active once the resource is loaded; there is nothing to configure.

### media_source support, from a security perspective

Home Assistant serves local media through short-lived, signed URLs (`/media/local/...?authSig=...`). Because these signatures act as bearer credentials for the media they point to, custom-ui now resolves `media-source://` URIs (e.g. in `entity_picture`) through the authenticated frontend instead of leaving the browser to fetch them as plain images.

Why this matters:

- A valid signed URL can be fetched by the browser without a separate Authorization header: the signature authenticates the request. Requests to protected media with missing, invalid or expired credentials can count as failed login attempts; repeated failures can trigger `ip_ban_enabled` when a login-attempt threshold is configured (see the [ip_ban docs](https://www.home-assistant.io/integrations/http/#ip-banning)).
- Signatures are short-lived credentials. Anything that displays or logs them (screenshots, screen shares, copy-paste, browser history) leaks access.
- Cards and entity pictures keep working with the full signed URLs. The display filters never modify `hass.states`; media-source resolution does substitute the resolved signed URL into the templated attribute in the frontend's copy of the state (and re-applies the states once a resolved URL changes), but the backend state machine is never touched.

For custom-ui resolution, return a `media-source://` URI from a custom-ui `templates.entity_picture` JavaScript template (see [the examples](EXAMPLES.md)). The resolver processes values returned by custom-ui templates; it does not automatically resolve a raw `entity_picture` set by a core template entity's `picture:` option or by `homeassistant: customize:`. Those raw URIs require a frontend consumer that supports media-source resolution.

### Signature redaction in Tools -> States and more-info

On the Tools -> States page and inside every more-info dialog, any URL query string carrying `authSig=` or `signature=` is cut from the displayed text, so a signed media URL renders as its plain path (`/media/local/x.png?authSig=...` -> `/media/local/x.png`). This is display masking only: the real values are untouched, cards keep working, and editable fields (the States "Set State" editor) are never rewritten, so saving a state keeps the real value.

Two caveats: Home Assistant's Copy buttons read the original value, so copied text can still contain a signature; treat it as sensitive. And this protects what you *see*; anything that re-exports attributes over the API still carries signatures.

### Clean more-info dialogs

The custom-ui bookkeeping attribute `templates` is now hidden entirely from more-info dialogs, so the dialog shows only meaningful attributes such as the resolved `entity_picture`. The full raw data (including `templates`) remains available in Tools -> States, with only the signature stripped from the rendered text.

### Debug console updated to current

The debug instructions now target the current frontend: open **Settings -> Tools -> Debug** (URL path `/config/tools/debug`) and turn on the request/response observation toggle. That sets `localStorage.debugConnection` in that browser only, which the resource reads on every update; no reload is needed for subsequent update logs.

With debug on you get:

- `[custom-ui] updates: N` — the templated-outputs-changed log. With many templated entities this is an expanded header group with the total, and one collapsed fold per domain (only when that domain has more than one changed entity; single-entity domains stay plain lines). A single change overall is one plain line. Domains are sorted by entity count, biggest first, and nothing is dropped — expanding a domain fold still lists every entity of that domain.

  ```
  ▼ [custom-ui] updates: 224
    ▶ scene (200)
    ▶ sensor (19)
    ▶ person (5)
  ```

  ```
  [custom-ui] updates: 1 (sensor.example_c)
  ```
- `[custom-ui] resolved <uri> (<mime_type>)` for every `media-source://` URI the frontend resolves, `[custom-ui] could not resolve media-source ...` warnings on failure, and a warning once over 500 distinct media-source URIs have been resolved.
- `[custom-ui] filtered view: X signature(s), Y attribute row(s)` whenever the Tools -> States / more-info filter rewrites a view, `[custom-ui] states/more-info filter installed` when the filter installs, and `[custom-ui] filter skipped a node:` / `[custom-ui] fallback sweep skipped:` warnings if a node could not be handled.

Turn the toggle off to stop debug logs. With debug on, the HA frontend itself logs the full signed URLs, which is the supported way to inspect them during troubleshooting.

### Other installation methods
See [INSTALLING](INSTALLING.md)

## Examples
See [EXAMPLES](EXAMPLES.md).

For examples, see [EXAMPLES.md](EXAMPLES.md) in this repo.

---

## Learn core Home Assistant customization 
It goes without saying that custom-ui is an extension of core Home Assistant functionality. As 
such, you should understand what is documented on 
[HomeAssistant.io](https://www.home-assistant.io/docs/configuration/customizing-entities/) about the
subject. 

Important to note, is that Home Assistant 
[core Jinja templating](https://home-assistant.io/docs/configuration/templating/) is calculated in 
the back-end, server side, (the device Home Assistant is running on). Custom-ui Javascript 
templating is calculated in the front-end, browser side, (the device Home Assistant is displayed 
on). 

Heavy templating might impact the performance of the system and will depend on processor power and 
memory available on either side of your devices.

### Caveats
Custom-ui can't customize everything. Entities created in python scripts (you need to set the 
customization in the script itself) and entities created by several add-ons can't be touched by 
custom-ui. E.g. Home Assistant Google Drive Backup. You can work 
around that by creating template sensors for those entities, which you can again customize in HA.

Also, do notice that changes to configuration used by this plugin will only apply on the state
change of the related entity. Thus, if you have already reloaded your new YAML config via Developer
Tools > YAML > Location & Customizations, but it didn't "kick in", try to force a state change in 
the entity you're testing

### Not all Lovelace cards are equal
Not all core HA cards use the same icon handling. Because of that, cards like
* [Picture-glance card](https://www.home-assistant.io/dashboards/picture-glance/)
* [Statistic card](https://www.home-assistant.io/dashboards/statistic/)

are not customized by `custom-ui`.

[UIX](https://uix.lf.technology) by @dcapslock, an amazing 
plugin for the Dashboard with many features, to the rescue.

### Interaction with UIX
Be aware that custom-ui is very impactful. As a matter of fact, it is 'stronger' than UIX. 
Meaning if you have e.g. a `customize_glob` on `icon_color` set using custom-ui, any UIX 
config won't work.

### Credits
I've been a longtime and heavy user of custom-ui, and this is the place to applaud Andrey for his 
amazing plugin. Home Assistant wouldn't be the same without the global customizing it enables us to do. Couldn't live without it! All credits go to @andrey-git.
You can read up on a bit if 
[history](HISTORY.md) how it came to this 
adapted version.
