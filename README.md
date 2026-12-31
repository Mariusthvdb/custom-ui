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

Home Assistant itself warns against overloading your entities with extra attributes, especially templated ones, and **actively discourages frontend plugins like custom-ui**.

Custom-ui does not re-introduce a templated `friendly_name` as the display name where the newer HA frontend uses entity-registry naming; see the [template naming caveat](EXAMPLES.md#templates).

So, if you want dashboard customization, prefer core features where possible.

If you need more, especially if you want to use templates, consider using [UIX](https://uix.lf.technology/) by @dcapslock, which allows the user to modify almost anything in the modern UI (the Frontend).

Use custom-ui only when nothing else covers your use case.

**So, again, only use custom-ui if you know what you are doing and if no other option is available.**

______

We can 
[customize entities in core Home Assistant](https://www.home-assistant.io/docs/configuration/customizing-entities/). 
However, this is rather limited. Three of the most important features Custom-ui offers on top of the core customization are support for:

* **Templates**
* **icon_color** attribute.
* **Signed** `media_source` **URLs**.


We can use these features **globally** in our Home Assistant configuration and thus create extremely powerful yet 
very compact customizations. Check the [examples](EXAMPLES.md) how.

<img width="492" alt="icon-color" src="https://user-images.githubusercontent.com/33354141/168234088-ee5a5b11-0e68-49fd-b664-6e5a13c79fb0.png">

**Did you know...**: custom-ui facilitates setting a [Jinja template on custom attributes](EXAMPLES.md#did-you-know) in core integrations that allow setting a custom attribute.

--- 

## Installation


### Manual Installation

1. Download [custom-ui.js](https://raw.githubusercontent.com/Mariusthvdb/custom-ui/master/custom-ui.js) (raw file; this build requires HA 2027.1+ and has no legacy fallback—use the latest 2026 release on older versions)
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

This build is offered in the Marketplace only on HA 2027.1 or newer; older versions should use the latest 2026 release.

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

The Marketplace serves this `custom-ui.js` build with a minimum of HA 2027.1.0b0 (the 2027.1 beta; see `hacs.json`); on older HA versions this build is not listed—use the latest 2026 release.

## What's new in the 20261221 release

This release makes custom-ui ready for Home Assistant's secure way of serving files from the media share: short-lived, signed URLs. Media-source handling and normal more-info cleanup are active once installed; signature redaction and debug logging have the separate options noted below.

- **[Secure pictures from the media share](TECHNICAL.md#media-source-resolution).** Point an entity picture at a `media-source://` URI from your media share (`/media`), the same format the Media Browser uses, and custom-ui takes care of the rest: it turns the URI into a picture your dashboards can display, without risking a lockout of your own IP.
- **[Signatures stay out of sight](TECHNICAL.md#signature-redaction).** Custom-ui can mask authorization signatures (signed URL query strings) in ordinary rendered Tools -> States and more-info Details views.

  This is display-only: raw `{}` YAML views and editable fields can still show signatures, and Copy buttons can copy them, so check these before sharing screenshots or copied text.
- **Clean more-info dialogs.** The `templates` attribute custom-ui adds behind the scenes no longer appears in normal more-info Details, leaving only the attributes that matter, such as the resolved entity picture. Raw `{}` YAML views remain fully raw.
- **[Debug logging made simple](TECHNICAL.md#debugging).** One switch: open **Settings -> Tools -> Debug** and turn on the request/response observation toggle, per browser.

**A note of caution:** set the `media-source://` URI on a template entity's `picture:` option, and custom-ui [handles the display](TECHNICAL.md#safe-and-unsafe-ways-to-set-a-uri). Do not set it as a fixed `entity_picture:` in `homeassistant: customize:`: elements that don't understand it will keep trying to load it as a plain picture, and Home Assistant can count those failed loads as failed logins and [ban your IP](https://www.home-assistant.io/integrations/http/#ip-filtering-and-banning).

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

### Optional signature redaction

Display-only `authSig`/`signature` redaction is **disabled by default**. To enable it, run `localStorage.setItem("customUiSignatureFilter", "true")` in the browser console and reload. To disable it, run `localStorage.removeItem("customUiSignatureFilter")` and reload. Normal more-info Details always hides `templates`; raw `{}` YAML views remain fully raw and are not rewritten. See [TECHNICAL](TECHNICAL.md#signature-redaction) for the behavior and limitations.

### Not all Lovelace cards are created equal

Whether a card shows your customizations depends on how the native HA card is implemented: some cards show both your templated `icon` and `icon_color`, some only the `icon`, and some do not pick up the customizations at all.

The [picture-glance card](https://www.home-assistant.io/dashboards/picture-glance/) is an example of a card that does show the customized `icon`, but not the `icon_color`, due to the card's specifics.

Where custom-ui stops, [UIX](https://uix.lf.technology/) might offer a solution.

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
