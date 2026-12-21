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

The Home Assistant developers advise keeping your entities clean, and warn against overloading them with extra attributes, especially templated ones. **They actively discourage frontend plugins like custom-ui**: if you want dashboard customization, prefer core features and [UIX](https://uix.lf.technology) by @dcapslock where possible. Use custom-ui only when nothing else covers your case.

**So, again, only use custom-ui if you know what you are doing and if no other option is available.**

______

We can 
[customize entities in core Home Assistant](https://www.home-assistant.io/docs/configuration/customizing-entities/). 
However, this is rather limited. Three of the most important features Custom-ui offers on top of the core customization are support for:

* **Templates**
* **icon_color** attribute.
* **Signed `media_source` URLs.** Home Assistant serves files from your media share through short-lived, signed URLs, and several stock dashboard elements cannot handle those on their own. Custom-ui takes care of them, so entity pictures served from your media share (`/media`) render safely. See [What's new in the 20261221 release](#whats-new-in-the-20261221-release).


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

### Other installation methods
See [INSTALLING](INSTALLING.md)

The Marketplace serves `custom-ui.js` (the 2026 build) and requires HA 2026.1 or newer (see `hacs.json`); on older HA versions this repository is not listed in the Marketplace — install `legacy/custom-ui.js` manually as described above.

## What's new in the 20261221 release

This release makes custom-ui ready for Home Assistant's secure way of serving files from the media share: short-lived, signed URLs. Everything below is always active once custom-ui is installed, and there is nothing to configure.

- **Secure pictures from the media share.** Point an entity picture at a `media-source://` URI from your media share (`/media`), the same format the Media Browser uses, and custom-ui takes care of the rest: it turns the URI into a picture your dashboards can display, without risking a lockout of your own IP. ([technical background](TECHNICAL.md#media-source-resolution))
- **Signatures stay out of sight.** Custom-ui masks the full authorization signature (signed URL query strings) from any exposure, both in Tools -> States and in the more-info dialog, so screenshots and screen shares of those pages do not reveal them.

  This is display-only: editable fields can still show signatures, and Copy buttons can copy them, so check these before sharing screenshots or copied text. ([technical background](TECHNICAL.md#signature-redaction))
- **Clean more-info dialogs.** The `templates` attribute custom-ui adds behind the scenes no longer appears in the more-info dialog, leaving only the attributes that matter, such as the resolved entity picture.
- **Debug logging made simple.** One switch: open **Settings -> Tools -> Debug** and turn on the request/response observation toggle, per browser. ([technical background](TECHNICAL.md#debugging))

**A note of caution:** set the `media-source://` URI on a template entity's `picture:` option, and custom-ui handles the display. Do not set it as a fixed `entity_picture:` in `homeassistant: customize:`: elements that don't understand it will keep trying to load it as a plain picture, and Home Assistant can count those failed loads as failed logins and ban your IP ([IP filtering and banning](https://www.home-assistant.io/integrations/http/#ip-filtering-and-banning)). ([technical background](TECHNICAL.md#safe-and-unsafe-ways-to-set-a-uri))

## Examples
See [EXAMPLES](EXAMPLES.md).

---

## Learn core Home Assistant customization 
It goes without saying that custom-ui is an extension of core Home Assistant functionality. As 
such, you should understand what is documented on 
[HomeAssistant.io](https://www.home-assistant.io/docs/configuration/customizing-entities/) about the
subject. 

Important to note, is that Home Assistant 
[core Jinja templating](https://www.home-assistant.io/docs/configuration/templating/) is calculated in 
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
Not all core HA cards handle custom-ui's customizations the same. The [glance card](https://www.home-assistant.io/dashboards/glance/) applies icon templates and `icon_color` correctly. The [picture-glance card](https://www.home-assistant.io/dashboards/picture-glance/) shows your customized icons, but ignores `icon_color`: the card applies its own icon styling. The [statistic card](https://www.home-assistant.io/dashboards/statistic/) is not customized by `custom-ui`.

Entity pictures, including the signed media-share pictures resolved by custom-ui, are substituted into the entity itself and therefore display correctly in all of these cards.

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
