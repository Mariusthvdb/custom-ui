// === Meta ===
const Name = "Custom-ui";
const Version = "20261223";
const Description = "apply custom icon_color, evaluate templates and media-source in attributes";
const Url = "https://github.com/Mariusthvdb/custom-ui";

// custom-ui's own attribute hidden in more-info dialogs (display-only;
// hass.states is never modified). Fixed, no YAML options.
const HideCustomUiTemplates = "templates";

console.groupCollapsed(
  `%c ${Name} ${Version} is installed \n%c ${Description} `,
  "color: gold; font-weight: bold; background: black",
  "color: white; font-weight: bold; background: steelblue"
);
console.log("Readme:", Url);
console.groupEnd();

// Define the custom-ui object and its methods
window.customUI = {
  // Cache of compiled template functions, keyed by function body
  _templateCache: new Map(),

  // Cache of resolved media-source URIs, keyed by URI, holding the signed URL
  // and the moment its authSig expires.
  _mediaSourceCache: new Map(),

  // In-flight media-source resolutions, keyed by URI, so each URI has only one
  // WebSocket request and one re-apply callback at a time.
  _mediaSourcePending: new Map(),

  // Last signed URL actually applied per media-source URI, used to only
  // force a template re-evaluation when the resolved value changed.
  _mediaSourceApplied: new Map(),

  // One-time flag for the unstable-template warning, so it is logged once per browser
  // session instead of on every state update.
  _mediaSourceChurnWarned: false,

  // URIs whose last resolution failed, mapped to the timestamp before which no new
  // resolve_media request is sent. Without this, a broken media-source URI would be
  // re-requested on every single state update.
  _mediaSourceRetryNotBefore: new Map(),

  // Reference to the home-assistant element hosting the hass object, updated on
  // every _updateHass call. Needed to force a template re-evaluation after an
  // asynchronous media-source resolution completes.
  _hassHost: null,

  // Debug logging follows this browser's own HA toggle (Settings > Tools > Debug
  // writes the localStorage "debugConnection" key), so each browser debugs independently.
  // Note: with that HA toggle on, HA itself logs every WebSocket frame ("Sent #N" /
  // "Received #N"). On busy views (persons, device trackers) that floods the console
  // independently of custom-ui — that is HA's logging, not a custom-ui loop. Leave
  // the toggle off unless debugging.
  get debug() {
    try { return !!localStorage.getItem("debugConnection"); } catch (e) { return false; }
  },

  // Helper function to find an element either in shadowRoot or regular DOM
  lightOrShadow(elem, selector) {
    const root = elem?.renderRoot ?? elem?.shadowRoot ?? elem;
    return root?.querySelector(selector);
  },

  // Resolve a media-source:// URI to a signed /media/...?authSig=... URL using the
  // HA WebSocket "media_source/resolve_media" command. A media-source:// URI is not
  // a fetchable URL on its own: the file lives on the authenticated /media share, so
  // any consumer (HA media browser, picture card since 2025.8, UIX background spark)
  // must resolve and sign it first. The signed URL is short-lived, hence the cache.
  // The signed URL (and its authSig) is never logged, not even with debug enabled.
  async resolveMediaSource(hass, uri) {
    const cached = this._mediaSourceCache.get(uri);
    // Refresh a little before the signature actually expires.
    if (cached && cached.expires > Date.now() + 30000) return cached;

    const result = await hass.callWS({
      type: "media_source/resolve_media",
      media_content_id: uri,
    });

    // HA signs media content URLs for 24 hours (CONTENT_AUTH_EXPIRY_TIME in
    // components/media_player/const.py), so cache the signed URL for 23 hours.
    // Re-signing more often would change the attribute value and make the
    // browser reload the image on every state update.
    const entry = { url: result.url, expires: Date.now() + 23 * 60 * 60 * 1000 };
    this._mediaSourceCache.set(uri, entry);
    // The cache is keyed by the exact string a template returned, so a template that
    // embeds a changing value (state, timestamp, ...) yields a new key — and therefore
    // one resolve_media WebSocket call — on every state update. Cap the cache and warn
    // once, so a misbehaving template is visible instead of silently flooding the WS log.
    if (this._mediaSourceCache.size > 500) {
      if (!this._mediaSourceChurnWarned) {
        this._mediaSourceChurnWarned = true;
        console.warn(
          "[custom-ui] over 500 distinct media-source URIs resolved; a template that " +
          "returns a different URI on every update re-resolves each time — return a " +
          "constant media-source:// URI per attribute"
        );
      }
      const oldest = this._mediaSourceCache.keys().next().value;
      this._mediaSourceCache.delete(oldest);
    }
    if (this.debug) console.log(`[custom-ui] resolved ${uri} (${result.mime_type})`);
    return entry;
  },

  // If a template returns a media-source:// string, substitute the signed URL.
  // Returns the cached URL only while its authSig is still valid — the browser
  // requesting an expired/invalid signature counts as a failed login in HA and can
  // trip ip_bans.yaml — and triggers a state re-apply once resolution completes.
  // Any other value passes through unchanged.
  maybeResolveMediaSource(value, hass) {
    if (typeof value !== "string" || !value.startsWith("media-source://")) {
      return value;
    }

    const cached = this._mediaSourceCache.get(value);
    // Never return a stale signed URL: an expired authSig requested by the
    // browser counts as a failed login and can get the IP banned (ip_bans.yaml).
    if (cached && cached.expires > Date.now()) return cached.url;

    const notBefore = this._mediaSourceRetryNotBefore.get(value);
    if (notBefore) {
      if (Date.now() < notBefore) return null;
      this._mediaSourceRetryNotBefore.delete(value);
    }

    if (!this._mediaSourcePending.has(value)) {
      const pending = this.resolveMediaSource(hass, value)
        .then(() => {
          this._mediaSourceRetryNotBefore.delete(value);
          const host = this._hassHost;
          const nowUrl = this._mediaSourceCache.get(value)?.url;
          // Only force a template re-evaluation when the resolved URL actually
          // changed, to avoid update loops.
          if (nowUrl && nowUrl !== this._mediaSourceApplied.get(value)) {
            this._mediaSourceApplied.set(value, nowUrl);
            if (host?._updateHass && host.hass?.states) {
              host._updateHass({ states: { ...host.hass.states } });
            }
          }
        })
        .catch((e) => {
          // Negative cache: do not re-request a failing URI on every state update;
          // retry at most once per 5 minutes. Bounded so many broken URIs cannot
          // grow the map without limit.
          this._mediaSourceRetryNotBefore.set(value, Date.now() + 5 * 60 * 1000);
          while (this._mediaSourceRetryNotBefore.size > 200) {
            this._mediaSourceRetryNotBefore.delete(
              this._mediaSourceRetryNotBefore.keys().next().value
            );
          }
          console.warn(`[custom-ui] could not resolve media-source ${value}: ${e.message}`);
        })
        .finally(() => {
          this._mediaSourcePending.delete(value);
        });
      this._mediaSourcePending.set(value, pending);
    }

    return null;
  },

  // Apply template attributes to an entity's attributes
  maybeApplyTemplateAttributes(hass, states, entity) {
    const templates = entity.attributes?.templates;
    if (!templates) return entity;

    const newAttributes = {};
    const templateKeys = Object.keys(templates);

    for (const key of templateKeys) {
      if (key === "state") {
        console.warn(
          `State templating is not supported anymore, please check your customization for ${entity.entity_id}`
        );
        continue;
      }

      const template = templates[key];
      // Templates always read the RAW attributes of their own entity: after pass 1
      // entity.attributes may already contain templated values, and a self-referencing
      // template (e.g. friendly_name reading attributes.friendly_name) would append its
      // own output again on pass 2 (see #180). Cross-entity reads still see pass-1
      // results through states/entities.
      const value = window.customUI.computeTemplate(
        template,
        hass,
        states,
        entity,
        entity.untemplated_attributes ?? entity.attributes,
        entity.untemplated_attributes?.[key] ?? entity.attributes[key],
        entity.untemplated_state ?? entity.state
      );

      if (value !== null) {
        const resolved = window.customUI.maybeResolveMediaSource(value, hass);
        if (resolved !== null) newAttributes[key] = resolved;
      }
    }

    if (!Object.keys(newAttributes).length) return entity;

    return {
      ...entity,
      attributes: {
        ...entity.attributes,
        ...newAttributes
      },
      untemplated_attributes: entity.untemplated_attributes ?? entity.attributes
    };
  },

  // Log which templated entities changed. The header is an expanded console group
  // with the total, so the domain rows indent underneath it and read as part of
  // it; a domain with more than one changed entity gets a collapsed fold holding
  // its full list, while a single-entity domain (or a single change overall)
  // stays a plain line that can be read at a glance. Domains are sorted by
  // entity count, biggest first.
  logChangedEntities(changedEntities) {
    const header = `[custom-ui] updates: ${changedEntities.length}`;
    if (changedEntities.length === 1) {
      console.log(`${header} (${changedEntities[0]})`);
      return;
    }
    console.group(header);
    const byDomain = new Map();
    for (const id of changedEntities) {
      const domain = id.split(".")[0] || id;
      let list = byDomain.get(domain);
      if (!list) byDomain.set(domain, (list = []));
      list.push(id);
    }
    const domains = [...byDomain.entries()].sort(
      (a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)
    );
    for (const [domain, ids] of domains) {
      if (ids.length > 1) {
        console.groupCollapsed(`${domain} (${ids.length})`);
        console.log(ids.join(", "));
        console.groupEnd();
      } else {
        console.log(ids[0]);
      }
    }
    console.groupEnd();
  },

  // Debug helpers for custom-ui's icon_color customizations. icon_color is
  // custom-ui's own attribute: HA has no native icon_color, so every value an
  // entity carries — a static customize: color, a customize glob, or a
  // Template integration attribute computed with Jinja — is a custom-ui
  // customization; the attribute only does anything because custom-ui reads
  // it. One one-time inventory fold lists all of them, except the values
  // custom-ui itself computes through its js templates, which the updates
  // log (logChangedEntities above) already reports on change. A
  // customization changing value or being removed rides in the updates log
  // too, as an "entity_id: old -> new" entry in its per-domain fold.
  logIconColorCustomizations(ids) {
    console.groupCollapsed(`[custom-ui] icon_color customizations (${ids.length})`);
    console.log(ids.join(", "));
    console.groupEnd();
  },

  // Install a hook to update the states with template attributes
  installTemplateAttributesHook() {
    customElements.whenDefined("home-assistant").then(() => {
      const homeAssistant = customElements.get("home-assistant");
      if (!homeAssistant?.prototype?._updateHass) return;

      const originalUpdate = homeAssistant.prototype._updateHass;

      homeAssistant.prototype._updateHass = function update(obj) {
        // Keep a reference to the host so asynchronous media-source resolutions
        // can force a template re-evaluation once the signed URL is known.
        window.customUI._hassHost = this;

        if (obj.states) {
          // Templates may depend on any entity, so evaluate against merged states.
          const previousStates = this.hass?.states || {};
          const states = { ...previousStates, ...obj.states };
          const hass = { ...this.hass, ...obj, states };
          const updatedStates = { ...states };
          const changedEntities = [];
          let statesUpdated = false;

          // Debug tracing state, hoisted once per update (the debug getter
          // reads localStorage; never call it in a loop). The tracer inventories
          // custom-ui icon_color customizations whose value arrives already
          // resolved in the attributes (static customize:, globs, Jinja
          // Template attributes); values custom-ui computes itself through js
          // templates are excluded here because the updates log already
          // reports them. Tracing keeps no extra state: a first sighting is
          // simply an entity with no previous applied state, and only
          // incoming keys are scanned.
          const debug = window.customUI.debug;
          // Entities that predate this hook already have previous applied
          // states, so absence from previousStates cannot identify a first
          // sighting. The first debug-enabled update therefore runs a
          // one-time full scan (the only one) to seed the inventory.
          const seeding = debug && !window.customUI._iconColorSeeded;
          const newIds = debug ? [] : null;

          const templatedKeys = Object.keys(states).filter(
            key => states[key].attributes?.templates
          );

          // First pass: evaluate every templated entity against the merged input states.
          for (const key of templatedKeys) {
            updatedStates[key] = window.customUI.maybeApplyTemplateAttributes(
              hass,
              states,
              states[key]
            );
          }

          // Second pass: re-evaluate against the first-pass results, so templates
          // reading another entity's templated attribute don't depend on key order.
          const firstPassHass = { ...hass, states: updatedStates };
          for (const key of templatedKeys) {
            updatedStates[key] = window.customUI.maybeApplyTemplateAttributes(
              firstPassHass,
              updatedStates,
              updatedStates[key]
            );
          }

          for (const key of templatedKeys) {
            const entity = states[key];
            const newEntity = updatedStates[key];
            const templateKeys = Object.keys(entity.attributes.templates);
            const previousEntity = previousStates[key];
            // Emit a new state object only when the templated output differs from
            // the previously APPLIED value (previousStates holds the already-templated
            // entity). Comparing against the raw input would always differ for a
            // resolved media-source URL, re-emitting a new object on every update —
            // and each new object identity re-renders cards, making picture cards
            // re-resolve media-source:// over the WebSocket every time (log flood).
            const changed = templateKeys.some(
              templateKey =>
                JSON.stringify(previousEntity?.attributes?.[templateKey]) !==
                JSON.stringify(newEntity.attributes[templateKey])
            );

            // Compare the RAW incoming entity against the raw values of the previously
            // applied one. The incoming object may itself be an already-templated entity
            // (merged states carry those), so normalize through untemplated_* on both
            // sides; object identity can't be used. Include last_changed/last_updated/
            // context so repeated state reports with fresh timestamps are preserved.
            const rawState = entity.untemplated_state ?? entity.state;
            const rawAttrs = entity.untemplated_attributes ?? entity.attributes;
            const prevRawState = previousEntity
              ? previousEntity.untemplated_state ?? previousEntity.state
              : undefined;
            const prevRawAttrs = previousEntity
              ? previousEntity.untemplated_attributes ?? previousEntity.attributes
              : undefined;
            const rawChanged =
              !previousEntity ||
              rawState !== prevRawState ||
              JSON.stringify(rawAttrs) !== JSON.stringify(prevRawAttrs) ||
              entity.last_changed !== previousEntity.last_changed ||
              entity.last_updated !== previousEntity.last_updated ||
              JSON.stringify(entity.context) !== JSON.stringify(previousEntity.context);

            if (changed || rawChanged) {
              // Apply the incoming entity with templates evaluated, so real state
              // updates are never dropped.
              states[key] = newEntity;
              statesUpdated = true;
              if (changed) changedEntities.push(entity.entity_id);
            } else if (states[key] !== previousEntity) {
              // Content unchanged but the incoming raw object replaced the applied one
              // in the merged states: restore the previously applied object for stable
              // identity, so cards don't re-render on every hass update.
              states[key] = previousEntity;
              statesUpdated = true;
            }
          }

          // Trace custom-ui icon_color customizations with a resolved value
          // (static customize:, globs, Jinja Template attributes). Light by
          // design: only incoming keys are visited. Entities whose icon_color
          // custom-ui computes itself (js templates) are skipped: the updates
          // log already reports their changes. Removals are changes too: a
          // customization losing its color is logged as a change to unset.
          if (debug) {
            if (seeding) {
              // One-time full scan at trace start: entities that predate the
              // hook already have previous states, so seed the inventory
              // from the merged post-template states, skipping entities
              // whose icon_color custom-ui computes itself in js templates
              // (covered by the updates log). This is the only full-states
              // scan in the tracer.
              window.customUI._iconColorSeeded = true;
              for (const key in states) {
                if (
                  states[key]?.attributes?.icon_color !== undefined &&
                  !states[key].attributes.templates
                ) {
                  newIds.push(key);
                }
              }
            } else {
              for (const key in obj.states) {
                const entity = states[key];
                if (!entity?.attributes || entity.attributes.templates) continue;
                const newColor = entity.attributes.icon_color;
                const previous = previousStates[key];
                if (!previous) {
                  if (newColor !== undefined) newIds.push(key);
                  continue;
                }
                const previousColor = previous.attributes?.icon_color;
                if (previousColor !== newColor) {
                  // Ride in the regular updates log: the entity keeps its
                  // per-domain fold, and the transition is part of the
                  // entry, so no separate icon_color log is needed.
                  changedEntities.push(`${key}: ${previousColor ?? "unset"} -> ${newColor ?? "unset"}`);
                }
              }
            }
            if (newIds.length > 0) window.customUI.logIconColorCustomizations(newIds);
          }

          if (window.customUI.debug && changedEntities.length > 0) {
            window.customUI.logChangedEntities(changedEntities);
          }

          if (statesUpdated) {
            obj = { ...obj, states: { ...states } };
          }
        }

        return originalUpdate.call(this, obj);
      };
    });
  },

  // Install a hook to update the entity card with custom styling
  installEntityCardStylingHook() {
    customElements.whenDefined("hui-entity-card").then(() => {
      const entityCard = customElements.get("hui-entity-card");
      if (!entityCard) return;

      if (entityCard.prototype?.updated) {
        const originalUpdated = entityCard.prototype.updated;

        entityCard.prototype.updated = function customUpdated(changedProps) {
          if (!changedProps.has("_config") && !changedProps.has("hass")) {
            return originalUpdated.call(this, changedProps);
          }

          const entityId = this._config?.entity;
          const iconColor = this.hass?.states?.[entityId]?.attributes?.icon_color;

          if (iconColor) {
            this.style?.setProperty("--state-icon-color", iconColor);
          } else {
            this.style?.removeProperty("--state-icon-color");
          }

          return originalUpdated.call(this, changedProps);
        };
      }
    });
  },

  // Install a hook to update the button card with custom styling
  installButtonCardStylingHook() {
    customElements.whenDefined("hui-button-card").then(() => {
      const buttonCard = customElements.get("hui-button-card");
      if (!buttonCard) return;

      if (buttonCard.prototype?.updated) {
        const originalUpdated = buttonCard.prototype.updated;

        buttonCard.prototype.updated = function customUpdated(changedProps) {
          if (!changedProps.has("_stateObj")) {
            return originalUpdated.call(this, changedProps);
          }

          const color = this._stateObj?.attributes?.icon_color;
          if (color) {
            this.style?.setProperty("--icon-primary-color", color);
          }

          return originalUpdated.call(this, changedProps);
        };
      }
    });
  },

  // Install a hook to update the Tile card with custom styling
  installTileCardStylingHook() {
    customElements.whenDefined("hui-tile-card").then(() => {
      const tileCard = customElements.get("hui-tile-card");
      if (!tileCard) return;

      if (tileCard.prototype?.updated) {
        const originalUpdated = tileCard.prototype.updated;

        tileCard.prototype.updated = function customUpdated(changedProps) {
          if (!changedProps.has("hass")) {
            return originalUpdated.call(this, changedProps);
          }

          const entityId = this._config?.entity;
          const iconColor = this.hass?.states?.[entityId]?.attributes?.icon_color;

          if (iconColor) {
            const haCard = this.renderRoot?.querySelector("ha-card");
            haCard?.style?.setProperty("--tile-color", iconColor, "important");
          }

          return originalUpdated.call(this, changedProps);
        };
      }
    });
  },

  // Install a hook to update the state badge with custom styling
  installStateBadgeStylingHook() {
    customElements.whenDefined("state-badge").then(() => {
      const stateBadge = customElements.get("state-badge");
      if (!stateBadge) return;

      // Reapply the icon_color on every update pass, via willUpdate, after the
      // original has run. The frontend's state-badge rebuilds _iconStyle from
      // scratch in willUpdate not only when stateObj changes, but also for the
      // brands access token (rotated by the frontend every ~30 minutes), dark
      // mode, the connection, stateColor and the override properties. A hook
      // that only reacts to stateObj changes loses the colour on those passes
      // until the entity's next state update (#182).
      if (stateBadge.prototype?.willUpdate) {
        const originalWillUpdate = stateBadge.prototype.willUpdate;

        stateBadge.prototype.willUpdate = function customWillUpdate(changedProps) {
          originalWillUpdate.call(this, changedProps);

          const attrs = this.stateObj?.attributes;
          const color = attrs?.icon_color;
          const hasPicture = !!attrs?.entity_picture;

          // Write only when the badge's own style has drifted from the wanted
          // colour (state change, or the frontend wiped it on brands token
          // rotation / dark mode / ...). On a correct pass this is a read of
          // three properties and the badge is left untouched.
          if (color && !hasPicture && this._iconStyle?.color !== color) {
            this.style.backgroundImage = "";
            this._showIcon = true;
            this._iconStyle = { color };
          }
        };
      } else if (stateBadge.prototype?.updated) {
        // Fallback for frontends without willUpdate on state-badge: the older
        // stateObj-based hook, which does not survive brands token rotation.
        const originalUpdated = stateBadge.prototype.updated;

        stateBadge.prototype.updated = function customUpdated(changedProps) {
          if (!changedProps.has("stateObj")) {
            return originalUpdated.call(this, changedProps);
          }

          const color = this.stateObj?.attributes?.icon_color;
          const hasPicture = !!this.stateObj?.attributes?.entity_picture;

          if (color && !hasPicture) {
            this.style.backgroundImage = "";
            this._showIcon = true;
            this._iconStyle = { color };
          }

          return originalUpdated.call(this, changedProps);
        };
      }
    });
  },

  // True when the node lives inside an editable surface (CodeMirror's .cm-content,
  // contenteditable, textarea/input). We must never rewrite those text nodes: the
  // States "Set State" YAML editor would then save the ellipsis instead of the URL.
  isEditableNode(node) {
    let el = node.nodeType === 1 ? node : node.parentElement;
    while (el) {
      const tag = el.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT") return true;
      if (el.isContentEditable) return true;
      if (el.classList && el.classList.contains("cm-content")) return true;
      const root = el.getRootNode ? el.getRootNode() : null;
      el = el.parentElement || (root && root.host) || null;
    }
    return false;
  },

  // Redact media signatures (authSig=... / signature=...) in a rendered DOM tree,
  // piercing shadow roots. Skips editable text nodes. Display-only: hass.states is
  // never modified, so cards keep the full signed URL.
  redactSignaturesInTree(node) {
    let count = 0;
    if (
      node.nodeType === 3 &&
      typeof node.nodeValue === "string" &&
      (node.nodeValue.includes("authSig=") || node.nodeValue.includes("signature=")) &&
      !this.isEditableNode(node)
    ) {
      // Drop the whole query string when it carries a signature parameter, so a signed
      // media URL displays as just its path: /media/local/x.png?authSig=... ->
      // /media/local/x.png. The parameter name must match exactly (a param like
      // x-signature= is left alone) and a #fragment is never part of the query match.
      const redacted = node.nodeValue.replace(/\?[^\s"'#;]*/g, (query) =>
        query
          .slice(1)
          .split("&")
          .some((p) => /^(authSig|signature)=/i.test(p))
          ? ""
          : query
      );
      if (redacted !== node.nodeValue) {
        node.nodeValue = redacted;
        count++;
      }
    }
    if (node.shadowRoot) count += this.redactSignaturesInTree(node.shadowRoot);
    const children = node.childNodes || [];
    for (let i = 0; i < children.length; i++) count += this.redactSignaturesInTree(children[i]);
    return count;
  },

  // Hide the row whose key label is custom-ui's own `templates` attribute, e.g. the
  // big `templates` block in more-info. Display-only. A "key label" is any element
  // whose own direct text (ignoring child elements like icons or nested spans) equals
  // the attribute name.
  hideAttributesInTree(node) {
    const hide = String(HideCustomUiTemplates || "").trim().toLowerCase();
    let count = 0;
    if (node.nodeType === 1 && hide) {
      const kids = Array.from(node.childNodes || []);
      const label = kids
        .filter((c) => c.nodeType === 3)
        .map((c) => c.nodeValue || "")
        .join("")
        .trim()
        .toLowerCase();
      if (label && label === hide) {
          // the row is the nearest ancestor holding key + value (>= 2 element
          // children), capped a few levels up so we never hide a big container
          let row =
            (node.closest &&
              node.closest("tr, [role='row'], ha-list-item-base, ha-list-item-button")) ||
            null;
          if (!row) {
            let p = node.parentElement || node.parentNode;
            for (let depth = 0; p && p.nodeType === 1 && depth < 4; depth++) {
              const elCount = Array.from(p.childNodes || []).filter((c) => c.nodeType === 1).length;
              if (elCount >= 2) {
                row = p;
                break;
              }
              p = p.parentElement || p.parentNode;
            }
            if (!row) row = node.parentElement || node.parentNode;
          }
          if (row && row.style && row.style.display !== "none") {
            row.style.display = "none";
            count++;
          }
      }
    }
    if (node.shadowRoot) count += this.hideAttributesInTree(node.shadowRoot);
    const children = node.childNodes || [];
    for (let i = 0; i < children.length; i++) count += this.hideAttributesInTree(children[i]);
    return count;
  },

  // Filter the rendered DOM of the Tools > States page (/config/tools/state) and of
  // more-info dialogs: redact media signatures in both; hide the fixed
  // HideCustomUiTemplates rows in more-info only — the states page always shows all
  // attributes.
  // Uses a MutationObserver so it works regardless of the page's element tag; shadow
  // roots are watched too. hass.states is untouched, so cards and entity pictures
  // keep the full signed URL.
  installUiFilterHook() {
    const onStatesPage = () =>
      location.pathname === "/config/tools/state" ||
      location.pathname.startsWith("/config/tools/state/");
    const ancestorDialog = (node) => {
      let r = node;
      while (r) {
        if (r.tagName === "HA-MORE-INFO-DIALOG") return r;
        r = r.parentNode || r.host || null;
      }
      return null;
    };
    const inScope = (node) => onStatesPage() || !!ancestorDialog(node);
    const observedRoots = new WeakSet();
    const moreInfoDialogs = new Set();
    let observer;
    // Recurse into every child AND every shadow root, even already-observed ones, so
    // nested shadow roots created before the hook installed are registered too.
    const watchShadowRoots = (node) => {
      if (node.shadowRoot) {
        if (!observedRoots.has(node.shadowRoot)) {
          observedRoots.add(node.shadowRoot);
          observer.observe(node.shadowRoot, { childList: true, subtree: true, characterData: true });
        }
        watchShadowRoots(node.shadowRoot);
      }
      const kids = node.childNodes || [];
      for (let i = 0; i < kids.length; i++) watchShadowRoots(kids[i]);
    };
    // allowHide: attribute-row hiding is more-info only; the states page always
    // shows all attributes. Signature redaction applies in both. When the scanned
    // node is a text node (Lit often adds bare text nodes), the hide pass inspects
    // its parent element, which holds the label text.
    const scan = (root, allowHide) => {
      const el = root.nodeType === 3 ? root.parentNode || root : root;
      const a = window.customUI.redactSignaturesInTree(root);
      const b = allowHide
        ? window.customUI.hideAttributesInTree(el)
        : 0;
      if (window.customUI.debug && (a > 0 || b > 0)) {
        console.log(
          `[custom-ui] filtered view: ${a} signature(s), ${b} attribute row(s)`
        );
      }
    };
    observer = new MutationObserver((muts) => {
      // one bad node must never abort the rest of the batch
      for (const m of muts) {
        try {
          const target = m.target;
          if (!inScope(target)) continue;
          if (m.type === "characterData") {
            scan(target, !!ancestorDialog(target));
          }
          if (m.addedNodes) {
            m.addedNodes.forEach((n) => {
              if (n.nodeType !== 1 && n.nodeType !== 3) return;
              const dlg = ancestorDialog(n);
              if (dlg) moreInfoDialogs.add(dlg);
              if (inScope(n)) scan(n, !!dlg);
              if (n.nodeType === 1) watchShadowRoots(n);
            });
          }
        } catch (e) {
          if (window.customUI.debug) console.warn("[custom-ui] filter skipped a node:", e);
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    // Observe every shadow root the moment it is created, so text rendered inside a
    // freshly attached root is filtered in the same microtask, before first paint
    // (kills the brief flash of the full signature).
    const originalAttachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function patchedAttachShadow(init) {
      const root = originalAttachShadow.call(this, init);
      if (root && !observedRoots.has(root)) {
        observedRoots.add(root);
        observer.observe(root, { childList: true, subtree: true, characterData: true });
      }
      return root;
    };
    // Fallback rescan once a second: states page when its route is active, plus any
    // more-info dialog currently open. Off-scope this only costs a pathname check.
    setInterval(() => {
      try {
        if (onStatesPage()) {
          scan(document.documentElement, false);
          watchShadowRoots(document.documentElement);
        }
        for (const dlg of moreInfoDialogs) {
          if (!dlg.isConnected) {
            moreInfoDialogs.delete(dlg);
            continue;
          }
          scan(dlg.shadowRoot || dlg, true);
          watchShadowRoots(dlg.shadowRoot || dlg);
        }
      } catch (e) {
        if (window.customUI.debug) console.warn("[custom-ui] fallback sweep skipped:", e);
      }
    }, 1000);
    if (window.customUI.debug) {
      console.log("[custom-ui] states/more-info filter installed");
    }
    if (onStatesPage()) {
      scan(document.documentElement, false);
      watchShadowRoots(document.documentElement);
    }
  },

  // Install all hooks
  installCustomHooks() {
    this.installTemplateAttributesHook();
    this.installEntityCardStylingHook();
    this.installButtonCardStylingHook();
    this.installTileCardStylingHook();
    this.installStateBadgeStylingHook();
    this.installUiFilterHook();
  },

  async init() {
    if (this.initDone) return;

    const main = this.lightOrShadow(document, "home-assistant");

    await new Promise((resolve) => {
      const intervalId = setInterval(() => {
        if (main?.hass?.states) {
          clearInterval(intervalId);
          resolve();
        }
      }, 100);
    });

    this.installCustomHooks();
    this.initDone = true;

    window.CUSTOM_UI_LIST = window.CUSTOM_UI_LIST || [];
    window.CUSTOM_UI_LIST.push({
      name: Name,
      version: `${Version} ${Description}`,
      url: Url
    });
  },

  // Evaluate a template expression (compiled functions are cached per template body)
  computeTemplate(template, hass, entities, entity, attributes, attribute, state) {
    const functionBody =
      template.indexOf("return") >= 0 ? template : `return \`${template}\`;`;

    try {
      let fn = this._templateCache.get(functionBody);
      if (!fn) {
        fn = new Function(
          "hass",
          "entities",
          "entity",
          "attributes",
          "attribute",
          "state",
          functionBody
        );
        this._templateCache.set(functionBody, fn);
      }
      return fn(hass, entities, entity, attributes, attribute, state);
    } catch (e) {
      console.warn(`${e.name}: ${e.message} in custom-ui template ${functionBody}`);
      return null;
    }
  }
};

// Initialize the custom-ui component
window.customUI.init();
