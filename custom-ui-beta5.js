// === Meta ===
const Name = "Custom-ui";
const Version = "20261217-beta5-z2";
const Description = "add attributes icon_color, templates and media-source support";
const Url = "https://github.com/Mariusthvdb/custom-ui";

// Attribute names hidden in more-info dialogs (display-only; hass.states is never
// modified). Global default; per-entity YAML customize can add more, e.g.:
//   homeassistant:
//     customize:
//       person.marijn:
//         hide_attributes: templates, entity_picture   # "all" or "*" hides every row
const HideAttributes = ["templates"];

// Hide the custom-ui bookkeeping attributes (templates, hide_attributes,
// hide_custom-ui itself, ...) EVERYWHERE, including the Tools > States attributes
// column. Global YAML option — set it on all entities:
//   homeassistant:
//     customize_glob:
//       "*":
//         hide_custom-ui: true
//
// Precedence for the states view: hide_custom-ui wins; if any entity sets
// hide_attributes, that explicit choice wins and the const below is ignored;
// only when NO YAML option is set at all does this const (default true) apply.
const HideAttributesInStates = true;

// The one fixed GLOBAL option: hide the custom-ui bookkeeping attributes (templates,
// hide_attributes, hide_custom-ui itself, ...) everywhere — more-info AND the Tools >
// States column. Set true once here, or toggle per browser via localStorage key
// "hideCustomUi" (same pattern as HA's debugConnection toggle), or set the entity
// attribute hide_custom-ui: true on any single entity.
const HideCustomUi = false;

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
  // Returns the cached URL when available (even a stale one while a refresh is in
  // flight, to avoid flicker) and triggers a state re-apply once resolution
  // completes. Any other value passes through unchanged.
  maybeResolveMediaSource(value, hass) {
    if (typeof value !== "string" || !value.startsWith("media-source://")) {
      return value;
    }

    const cached = this._mediaSourceCache.get(value);
    if (cached && cached.expires > Date.now()) return cached.url;

    const notBefore = this._mediaSourceRetryNotBefore.get(value);
    if (notBefore) {
      if (Date.now() < notBefore) return cached ? cached.url : null;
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

    return cached ? cached.url : null;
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
      const value = window.customUI.computeTemplate(
        template,
        hass,
        states,
        entity,
        entity.attributes,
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
            const outputChanged = templateKeys.some(
              templateKey =>
                JSON.stringify(previousEntity?.attributes?.[templateKey]) !==
                JSON.stringify(newEntity.attributes[templateKey])
            );
            // Emit a new state object only when the templated output differs from
            // the previously APPLIED value (previousStates holds the already-templated
            // entity). Comparing against the raw input would always differ for a
            // resolved media-source URL, re-emitting a new object on every update —
            // and each new object identity re-renders cards, making picture cards
            // re-resolve media-source:// over the WebSocket every time (log flood).
            const needsApply = templateKeys.some(
              templateKey =>
                JSON.stringify(previousEntity?.attributes?.[templateKey]) !==
                JSON.stringify(newEntity.attributes[templateKey])
            );

            if (needsApply) {
              states[key] = newEntity;
              statesUpdated = true;
            } else if (previousEntity && states[key] !== previousEntity) {
              // Output unchanged: keep the previously applied object so its identity
              // — and with it card re-renders — stays stable across updates.
              states[key] = previousEntity;
              statesUpdated = true;
            }

            if (outputChanged) changedEntities.push(entity.entity_id);
          }

          if (window.customUI.debug && changedEntities.length > 0) {
            console.log(
              `[custom-ui] template outputs changed: ${changedEntities.length} (${changedEntities.join(", ")})`
            );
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

      if (stateBadge.prototype?.updated) {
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
      // Drop the whole query string when it carries a signature, so a signed media
      // URL displays as just its path: /media/local/x.png?authSig=... -> /media/local/x.png
      const redacted = node.nodeValue.replace(
        /\?[^#\s"';]*\b(authSig|signature)=[^#\s"';]*/gi,
        ""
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

  // Collect hide-attribute names from the global HideAttributes const plus every
  // entity's `hide_attributes` / `hide attributes` attribute (comma-separated;
  // "all" or "*" hides every attribute row). Display-only.
  // Global hide list = the HideAttributes const, plus the custom-ui bookkeeping keys
  // when the global hide_custom-ui switch is on. Per-entity `hide_attributes` lists
  // live in hideByEntity and only apply to that entity (more-info and its states row).
  refreshHideAttributes() {
    const globalNames = new Set(
      (HideAttributes || []).map((s) => String(s).trim().toLowerCase())
    );
    let hideAll = globalNames.has("all") || globalNames.has("*");
    globalNames.delete("all");
    globalNames.delete("*");
    const hideByEntity = new Map();
    let hideCustomUi = !!HideCustomUi;
    try {
      // browser toggle, like HA's own debugConnection setting
      if (localStorage.getItem("hideCustomUi")) hideCustomUi = true;
    } catch (e) {
      /* ignore */
    }
    let userHideAttributes = false;
    try {
      const main = this.lightOrShadow(document, "home-assistant");
      const states = main?.hass?.states || {};
      for (const entityId of Object.keys(states)) {
        const attrs = states[entityId]?.attributes || {};
        for (const attrKey of ["hide_attributes", "hide attributes"]) {
          const v = attrs[attrKey];
          if (v == null) continue;
          userHideAttributes = true;
          let set = hideByEntity.get(entityId);
          if (!set) hideByEntity.set(entityId, (set = new Set()));
          set.add(attrKey);
          String(v)
            .split(",")
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean)
            .forEach((s) => {
              if (s === "all" || s === "*") set.add("*");
              else {
                set.add(s);
                set.add(s.replace(/ /g, "_")); // accept "entity picture" for entity_picture
              }
            });
        }
        for (const attrKey of ["hide_custom-ui", "hide_custom_ui", "hide custom-ui"]) {
          const v = attrs[attrKey];
          if (v == null) continue;
          if (v === true || ["true", "yes", "on", "1"].includes(String(v).trim().toLowerCase())) {
            hideCustomUi = true;
          }
        }
      }
    } catch (e) {
      /* keep global list */
    }
    const bookkeeping = [
      "templates", "hide_attributes", "hide attributes",
      "hide_custom-ui", "hide_custom_ui", "hide custom-ui",
    ];
    if (hideCustomUi) bookkeeping.forEach((n) => globalNames.add(n));
    this.globalNames = globalNames;
    this.hideByEntity = hideByEntity;
    this.hideCustomUi = hideCustomUi;
    this.userHideAttributes = userHideAttributes;
    // union kept for debugDump / fallback
    this.hideAttributeNames = new Set(globalNames);
    for (const set of hideByEntity.values()) for (const n of set) this.hideAttributeNames.add(n);
    this.hideAllAttributes = hideAll;
    if (this.debug) {
      const sig = `${[...globalNames].join(",")}|${hideByEntity.size}|${hideCustomUi}`;
      if (sig !== this._lastHideSig) {
        this._lastHideSig = sig;
        console.log(
          `[custom-ui] hide list: ${[...globalNames].join(", ") || "(none)"}` +
            (hideByEntity.size ? ` | per-entity: ${hideByEntity.size} entities` : "") +
            (hideCustomUi ? " | hide_custom-ui ON" : "")
        );
      }
    }
  },

  // Effective hide set for a given entity: global const + that entity's own
  // hide_attributes list (a "*" entry hides everything for that entity).
  namesForEntity(entityId) {
    const names = new Set(this.globalNames || []);
    if (entityId && this.hideByEntity) {
      const own = this.hideByEntity.get(entityId);
      if (own) for (const n of own) names.add(n);
    }
    return names;
  },

  hideAllForEntity(entityId) {
    if (this.hideAllAttributes) return true;
    const own = entityId && this.hideByEntity && this.hideByEntity.get(entityId);
    return !!own && own.has("*");
  },

  // Resolve which entity a rendered node belongs to: a more-info dialog knows its
  // entity id; on the states page the row carries the entity id in a cell.
  entityIdForNode(node) {
    let r = node;
    while (r) {
      if (r.tagName === "HA-MORE-INFO-DIALOG") {
        return r.stateObj?.entity_id || r._entityId || null;
      }
      r = r.parentNode || r.host || null;
    }
    const row = node.closest && node.closest("tr, [role='row']");
    if (row) {
      const cells = Array.from(row.querySelectorAll("[role='cell'], td, .mdc-data-table__cell"));
      for (const cell of cells) {
        const t = (cell.textContent || "").trim();
        if (/^[a-z][a-z0-9_]*\.[a-z0-9_]+$/.test(t)) return t;
      }
    }
    return null;
  },

  // Hide rows whose key label matches the hide list (the old `hide_attributes`),
  // e.g. the big `templates` block in more-info. Display-only. A "key label" is any
  // element whose own direct text (ignoring child elements like icons or nested
  // spans) equals the attribute name.
  hideAttributesInTree(node, names, hideAll) {
    const hide = names || window.customUI.hideAttributeNames;
    if (hideAll == null) hideAll = !!window.customUI.hideAllAttributes;
    let count = 0;
    if (node.nodeType === 1 && (hideAll || (hide && hide.size))) {
      const kids = Array.from(node.childNodes || []);
      const label = kids
        .filter((c) => c.nodeType === 3)
        .map((c) => c.nodeValue || "")
        .join("")
        .trim()
        .toLowerCase();
      if (label && (hideAll || hide.has(label))) {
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
    if (node.shadowRoot) count += this.hideAttributesInTree(node.shadowRoot, names, hideAll);
    const children = node.childNodes || [];
    for (let i = 0; i < children.length; i++) count += this.hideAttributesInTree(children[i], names, hideAll);
    return count;
  },

  // Strip hidden attribute keys from a rendered YAML-ish attributes text block (the
  // Tools > States attributes column). Line-based: a hidden key's line plus its more-
  // indented continuation lines are removed. Display-only; skips editable nodes.
  stripHiddenAttributesInTree(node, names, hideAll) {
    const hide = names || window.customUI.globalNames || window.customUI.hideAttributeNames;
    if (hideAll == null) hideAll = !!window.customUI.hideAllAttributes;
    // precedence: hide_custom-ui wins; an explicit hide_attributes disables the
    // default; only with no YAML option at all does HideAttributesInStates apply
    const inStates =
      !!window.customUI.hideCustomUi ||
      (!window.customUI.userHideAttributes && HideAttributesInStates);
    if (!inStates || (!hideAll && (!hide || !hide.size))) return 0;
    const keyLineRe = /^[ \t]*([^\s:#][^:]*?)[ \t]*:(?:[ \t]|$)/;
    const keyOf = (line) => {
      const m = line.match(keyLineRe);
      return m ? m[1].replace(/^["']|["']$/g, "").trim().toLowerCase() : null;
    };
    let count = 0;
    if (node.nodeType === 1) {
      const kids = Array.from(node.childNodes || []);
      const hasElChild = kids.some((c) => c.nodeType === 1);
      if (!hasElChild && kids.length) {
        // leaf element whose text starts with a hidden "key:" line (the states table
        // renders each attribute as its own element) — hide the whole entry
        const own = kids.map((c) => c.nodeValue || "").join("");
        const firstLine = own.split("\n")[0];
        const firstKey = keyOf(firstLine);
        if (firstKey && (hideAll || hide.has(firstKey)) && own.trim() !== "") {
          if (node.style && node.style.display !== "none") {
            node.style.display = "none";
            count++;
          }
          // block value (key line ends with ":"): the value may live in following
          // sibling nodes — hide those too, until the next real attribute line
          const m = firstLine.match(keyLineRe);
          const rest = m ? firstLine.slice(m[0].length) : "";
          if (rest.trim() === "" && node.parentNode) {
            const all = Array.from(node.parentNode.childNodes || []);
            for (let j = all.indexOf(node) + 1; j < all.length; j++) {
              const sib = all[j];
              const txt = sib.nodeType === 3 ? sib.nodeValue || "" : sib.textContent || "";
              const first = txt.split("\n")[0];
              const isContinuation =
                txt.trim() === "" ||
                /^[ \t]/.test(first) ||
                /:\s*[>|][+-]?\s*$/.test(first);
              if (!isContinuation) break;
              if (sib.nodeType === 3) sib.nodeValue = "";
              else if (sib.style && sib.style.display !== "none") {
                sib.style.display = "none";
                count++;
              }
            }
          }
        }
      }
    }
    if (
      node.nodeType === 3 &&
      typeof node.nodeValue === "string" &&
      node.nodeValue.includes("\n") &&
      !this.isEditableNode(node)
    ) {
      const lines = node.nodeValue.split("\n");
      const out = [];
      let skipIndent = null;
      for (const line of lines) {
        const indent = (line.match(/^[ \t]*/) || [""])[0].length;
        if (skipIndent !== null) {
          if (line.trim() === "" || indent > skipIndent) continue;
          skipIndent = null;
        }
        const m = line.match(/^[ \t]*([^\s:#][^:]*?)[ \t]*:(?:[ \t]|$)/);
        if (m) {
          const key = m[1].replace(/^["']|["']$/g, "").trim().toLowerCase();
          if (hideAll || (hide && hide.has(key))) {
            skipIndent = indent;
            continue;
          }
        }
        out.push(line);
      }
      const stripped = out.join("\n");
      if (stripped !== node.nodeValue) {
        node.nodeValue = stripped;
        count++;
      }
    }
    if (node.shadowRoot) count += this.stripHiddenAttributesInTree(node.shadowRoot, names, hideAll);
    const children = Array.from(node.childNodes || []);
    for (let i = 0; i < children.length; i++) count += this.stripHiddenAttributesInTree(children[i], names, hideAll);
    return count;
  },

  // Filter the rendered DOM of the Tools > States page (/config/tools/state) and of
  // more-info dialogs: redact media signatures in both; hide configured attribute
  // rows (hide_attributes) in more-info, and optionally strip them from the states
  // attributes text (HideAttributesInStates).
  // Uses a MutationObserver so it works regardless of the page's element tag; shadow
  // roots are watched too. hass.states is untouched, so cards and entity pictures
  // keep the full signed URL.
  installUiFilterHook() {
    window.customUI.refreshHideAttributes();
    // fire-dom-event hook: toggles (or sets, via detail.on) the global hide switch.
    // HA core's fire-dom-event action always fires "ll-custom" with the action
    // config as detail (event_type is NOT a real event name there), so we listen for
    // both ll-custom (matching detail.event_type) and the literal event name.
    let lastToggle = { type: null, at: 0 };
    const onHideToggleEvent = (ev) => {
      const d = ev?.detail || {};
      const matches =
        ev.type === "custom-ui:toggle-hide-custom-ui" ||
        d.event_type === "custom-ui:toggle-hide-custom-ui" ||
        d.customUiToggleHide === true;
      if (!matches) return;
      // a fire-dom-event + uix:javascript badge fires both ll-custom and the literal
      // event for one tap — skip a cross-type repeat within 800ms, but allow genuine
      // repeated taps of the same event type
      const now = Date.now();
      if (now - lastToggle.at < 800 && lastToggle.type !== ev.type) return;
      lastToggle = { type: ev.type, at: now };
      const onRaw = d.on != null ? d.on : d.data && d.data.on;
      const on = onRaw != null ? !!onRaw : !window.customUI.hideCustomUi;
      window.customUI.setHideCustomUi(on);
      if (window.customUI.debug) {
        console.log(`[custom-ui] hide_custom-ui ${on ? "ON" : "OFF"} (DOM event)`);
      }
    };
    window.addEventListener("custom-ui:toggle-hide-custom-ui", onHideToggleEvent);
    window.addEventListener("ll-custom", onHideToggleEvent);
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
      const entityId = window.customUI.entityIdForNode(el);
      const names = window.customUI.namesForEntity(entityId);
      const hideAll = window.customUI.hideAllForEntity(entityId);
      const a = window.customUI.redactSignaturesInTree(root);
      const b = allowHide
        ? window.customUI.hideAttributesInTree(el, names, hideAll)
        : 0;
      const c = window.customUI.stripHiddenAttributesInTree(root, names, hideAll);
      if (window.customUI.debug && (a > 0 || b > 0 || c > 0)) {
        console.log(
          `[custom-ui] filtered view: ${a} signature(s), ${b} attribute row(s), ${c} attribute block(s)`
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
        window.customUI.refreshHideAttributes();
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

  // Toggle the global hide_custom-ui switch from the browser console, same mechanism
  // as HA's own debug toggle (localStorage key "hideCustomUi"):
  //   customUI.setHideCustomUi(true)   // on
  //   customUI.setHideCustomUi(false)  // off
  // ...or from a Lovelace button via fire-dom-event:
  //   action: fire-dom-event
  //   event_type: custom-ui:toggle-hide-custom-ui     # optional detail: { on: true|false }
  setHideCustomUi(on) {
    try {
      if (on) localStorage.setItem("hideCustomUi", "1");
      else localStorage.removeItem("hideCustomUi");
    } catch (e) {
      /* ignore */
    }
    this.refreshHideAttributes();
    return !!this.hideCustomUi;
  },

  // Debug helper: run `customUI.debugDump()` in the browser console with a more-info
  // dialog open. Prints what the UI filter sees: route, hide list, open dialogs, and
  // the elements whose direct text matches a hidden attribute name.
  debugDump() {
    const roots = [];
    const collect = (root) => {
      if (!root || !root.querySelectorAll) return;
      roots.push(root);
      root.querySelectorAll("*").forEach((el) => el.shadowRoot && collect(el.shadowRoot));
    };
    collect(document);
    const dialogs = [];
    for (const root of roots) {
      root.querySelectorAll("ha-more-info-dialog").forEach((d) => dialogs.push(d));
    }
    const names = this.hideAttributeNames || new Set();
    const hits = [];
    for (const root of roots) {
      root.querySelectorAll("*").forEach((el) => {
        const own = [...el.childNodes]
          .filter((c) => c.nodeType === 3)
          .map((c) => c.nodeValue || "")
          .join("")
          .trim()
          .toLowerCase();
        if (own && names.has(own)) hits.push(el.outerHTML.slice(0, 300));
      });
    }
    console.log("[custom-ui] debugDump", {
      version: Version,
      pathname: location.pathname,
      hideList: [...names],
      hideAll: !!this.hideAllAttributes,
      dialogs: dialogs.length,
      matchingLabelEls: hits
    });
    return hits;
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
