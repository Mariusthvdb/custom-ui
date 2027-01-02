// === Meta ===
const Name = "Custom-ui";
const Version = "202701-beta4";
const Description = "apply custom icon_color, evaluate templates and media-source in attributes";
const Url = "https://github.com/Mariusthvdb/custom-ui";

// custom-ui's own attribute hidden in more-info dialogs (display-only;
// hass.states is never modified). Fixed, no YAML options.
const HideCustomUiTemplates = "templates";
const PendingTemplateDependency = Symbol("pending template dependency");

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
      this._mediaSourceApplied.delete(oldest);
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
          const nowUrl = this._mediaSourceCache.get(value)?.url;
          // Only force a template re-evaluation when the resolved URL actually
          // changed, to avoid update loops.
          if (nowUrl && nowUrl !== this._mediaSourceApplied.get(value)) {
            this._mediaSourceApplied.set(value, nowUrl);
            while (this._mediaSourceApplied.size > 500) {
              this._mediaSourceApplied.delete(this._mediaSourceApplied.keys().next().value);
            }
            this._refreshTemplates?.();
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
  *maybeApplyTemplateAttributes(hass, states, entity, pendingDependency) {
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
      // The entity being evaluated is always the raw object. Other entities
      // are resolved on demand through states/entities.
      let value;
      let dependency;
      do {
        value = this.computeTemplate(
          template,
          hass,
          states,
          entity,
          entity.attributes,
          entity.attributes[key],
          entity.state,
          pendingDependency
        );
        dependency = pendingDependency();
        if (dependency !== undefined) yield dependency;
      } while (dependency !== undefined);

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

  evaluateTemplates(hass, states, templatedKeys, updatedStates = { ...states }) {
    // Resolve dependencies on an explicit stack. An incomplete attribute
    // is evaluated again after its dependency is ready; completed attributes
    // and entities are not repeated. Only a cycle's back edge reads raw state.
    const resolved = new Set();
    const resolving = new Set();
    const stack = [];
    let dependency;
    const pendingDependency = () => dependency;
    const view = new Proxy(states, {
      get(target, key) {
        if (!templatedKeys.has(key)) return Reflect.get(target, key);
        if (resolved.has(key)) return updatedStates[key];
        if (resolving.has(key)) return states[key];
        dependency ??= key;
        throw PendingTemplateDependency;
      }
    });
    const templateHass = Object.create(hass, {
      states: { value: view, enumerable: true }
    });
    const push = key => {
      resolving.add(key);
      stack.push([key, this.maybeApplyTemplateAttributes(
        templateHass, view, states[key], pendingDependency
      )]);
    };

    // Root order makes cycle fallback independent of input ordering.
    for (const key of [...templatedKeys].sort()) {
      if (resolved.has(key)) continue;
      push(key);
      while (stack.length) {
        const [current, evaluation] = stack[stack.length - 1];
        dependency = undefined;
        const { done, value } = evaluation.next();
        if (done) {
          updatedStates[current] = value;
          resolved.add(current);
          resolving.delete(current);
          stack.pop();
        } else {
          push(value);
        }
      }
    }
    return updatedStates;
  },

  // HA 2027.1: built-in cards read the hub, while hass.states and custom
  // elements read the legacy collection. Give both the same derived objects.
  // Never write to the WebSocket store: HA applies its next diff to those values.
  installStateView(host) {
    const connection = host.hass.connection;
    const provider = host.__entityStatesHubProvider;
    const hub = provider?.value;
    const collection = connection?._ent;
    const context = host.__lazyContextProviders?.states;
    if (!hub?.subscribe || !hub.states || !context?.setConnection ||
        !Object.getOwnPropertyDescriptor(collection ?? {}, "state")?.configurable) {
      return false;
    }

    // Keep input and derived state views in sync incrementally. Only materialize a
    // fresh snapshot when a consumer actually reads hass.states.
    let input = {};
    let output = {};
    const states = new Map();
    const listeners = new Set();
    const templated = new Set();
    let snapshot;
    const record = () => snapshot ??= Object.fromEntries(states);

    const update = (raw, { replace, changed }) => {
      // A template may read any other entity. Include changes to its output
      // even if the templated entity itself wasn't in the incoming batch.
      const previous = new Map();
      const changedEntities = [];
      if (replace) {
        input = {};
        output = {};
        states.clear();
        templated.clear();
      }
      for (const id of replace ? raw.keys() : changed.keys()) {
        const entity = raw.get(id);
        if (!replace) previous.set(id, states.get(id));
        if (entity) input[id] = entity;
        else delete input[id];
        if (entity?.attributes?.templates) {
          templated.add(id);
        } else {
          templated.delete(id);
          if (entity) {
            output[id] = entity;
            states.set(id, entity);
          } else {
            delete output[id];
            states.delete(id);
          }
        }
      }

      if (templated.size) {
        const hass = Object.create(host.hass, { states: { value: input, enumerable: true } });
        this.evaluateTemplates(hass, input, templated, output);
        for (const id of templated) {
          const before = states.get(id);
          const after = output[id];
          const different = Object.keys(input[id].attributes.templates).some(
            key => JSON.stringify(before?.attributes[key]) !== JSON.stringify(after.attributes[key])
          );
          if (!replace && !changed.has(id) && !different) continue;
          if (different) changedEntities.push(id);
          if (!replace) previous.set(id, before);
          states.set(id, after);
        }
      }

      if (this.debug) {
        const newIds = [];
        if (!this._iconColorSeeded) {
          this._iconColorSeeded = true;
          for (const [id, entity] of states) {
            if (
              entity?.attributes?.icon_color !== undefined &&
              !entity.attributes.templates
            ) {
              newIds.push(id);
            }
          }
        } else if (!replace) {
          for (const id of changed.keys()) {
            const entity = states.get(id);
            if (entity?.attributes?.templates) continue;
            const previousEntity = previous.get(id);
            const newColor = entity?.attributes?.icon_color;
            const previousColor = previousEntity?.attributes?.icon_color;
            if (!previousEntity) {
              if (newColor !== undefined) newIds.push(id);
            } else if (previousColor !== newColor) {
              changedEntities.push(`${id}: ${previousColor ?? "unset"} -> ${newColor ?? "unset"}`);
            }
          }
        }
        if (newIds.length) this.logIconColorCustomizations(newIds);
      }
      if (this.debug && changedEntities.length) this.logChangedEntities(changedEntities);

      if (!replace && !previous.size) return;
      snapshot = undefined;
      for (const listener of [...listeners]) {
        if (!listeners.has(listener)) continue;
        try {
          listener(states, { replace, changed: previous });
        } catch (err) {
          console.error("[custom-ui] State listener failed", err);
        }
      }
    };

    update(hub.states, { replace: true });
    this._refreshTemplates = () => update(hub.states, { replace: false, changed: new Map() });
    hub.subscribe(update);

    const view = {
      states,
      get ready() { return hub.ready; },
      subscribe(listener) {
        // Match the store's initial delivery, unless a batch arrives first.
        let initial = true;
        const notify = (current, change) => {
          const next = initial ? { replace: true, changed: new Map() } : change;
          initial = false;
          listener(current, next);
        };
        listeners.add(notify);
        queueMicrotask(() => {
          if (initial && listeners.has(notify)) notify(states);
        });
        return () => listeners.delete(notify);
      }
    };
    // The root getter already closes over this collection. Reconnect existing
    // context consumers too, including cards mounted before custom-ui loaded.
    Object.defineProperty(collection, "state", { get: record });
    collection.subscribe = callback => view.subscribe(() => callback(record()));
    context.setConnection(connection);
    provider.setValue(new hub.constructor(view));
    return true;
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

  // Install a hook to update the entity card with custom styling
  installEntityCardStylingHook() {
    customElements.whenDefined("hui-entity-card").then(() => {
      const entityCard = customElements.get("hui-entity-card");
      if (!entityCard) return;

      if (entityCard.prototype?.updated) {
        const originalUpdated = entityCard.prototype.updated;

        entityCard.prototype.updated = function customUpdated(changedProps) {
          if (!changedProps.has("_config") && !changedProps.has("hass") && !changedProps.has("_stateObj")) {
            return originalUpdated.call(this, changedProps);
          }

          const entityId = this._config?.entity;
          const entity = this._stateObj ?? this.hass?.states?.[entityId];
          const iconColor = entity?.attributes?.icon_color;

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
          const icon = this.renderRoot?.querySelector("ha-state-icon");
          if (icon) icon.style.color = color || "";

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
          // The tile rewrites --tile-color on every render, including a
          // reconnect or layout update with no change to the entity itself.
          const entityId = this._config?.entity;
          const entity = this._stateObj ?? this.hass?.states?.[entityId];
          const iconColor = entity?.attributes?.icon_color;

          const haCard = this.renderRoot?.querySelector("ha-card");
          if (iconColor) {
            haCard?.style?.setProperty("--tile-color", iconColor, "important");
          } else if (haCard?.style.getPropertyPriority("--tile-color") === "important") {
            haCard.style.removeProperty("--tile-color");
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

      // Reapply the icon_color after the original willUpdate has run. The
      // frontend rebuilds _iconStyle in willUpdate not only when stateObj
      // changes, but also on brands access token rotation (~30 minutes), dark
      // mode and other reactive properties, which wiped our colour (#182).
      // Write only when the badge's own style has drifted from the wanted
      // colour, so correct passes are left untouched.
      const originalWillUpdate = stateBadge.prototype.willUpdate;
      if (!originalWillUpdate) return;

      stateBadge.prototype.willUpdate = function customWillUpdate(changedProps) {
        originalWillUpdate.call(this, changedProps);
        const color = this.stateObj?.attributes?.icon_color;
        if (
          color &&
          !this.stateObj?.attributes?.entity_picture &&
          this._iconStyle?.color !== color
        ) {
          this.style.backgroundImage = "";
          this._showIcon = true;
          this._iconStyle = { ...this._iconStyle, color };
        }
      };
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
      node.nodeType === 1 &&
      (node.isContentEditable || (node.classList && node.classList.contains("cm-content")))
    ) {
      return 0;
    }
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
    if (
      node.nodeType === 1 &&
      (node.isContentEditable || (node.classList && node.classList.contains("cm-content")))
    ) {
      return 0;
    }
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
      if (label && label === hide && !this.isEditableNode(node)) {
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
  // more-info dialogs. Signature redaction is opt-in; HideCustomUiTemplates rows are
  // always hidden in more-info only — the states page always shows all attributes.
  // Uses a MutationObserver so it works regardless of the page's element tag; shadow
  // roots are watched only when needed. hass.states is untouched, so cards and entity
  // pictures keep the full signed URL.
  installUiFilterHook() {
    const signatureFilter = this.isSignatureFilterEnabled();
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
    const watchShadowRoots = (node) => {
      if (node.shadowRoot && !observedRoots.has(node.shadowRoot)) {
        observedRoots.add(node.shadowRoot);
        observer.observe(node.shadowRoot, { childList: true, subtree: true, characterData: true });
        watchShadowRoots(node.shadowRoot);
      }
      const kids = node.childNodes || [];
      for (let i = 0; i < kids.length; i++) watchShadowRoots(kids[i]);
    };
    // allowHide: attribute-row hiding is more-info only; the states page always
    // shows all attributes. Signature redaction is controlled by signatureFilter.
    // When the scanned node is a text node (Lit often adds bare text nodes), the
    // hide pass inspects its parent element, which holds the label text.
    const scan = (root, allowHide) => {
      if (!signatureFilter && !allowHide) return;
      const el = root.nodeType === 3 ? root.parentNode || root : root;
      const a = signatureFilter
        ? window.customUI.redactSignaturesInTree(root)
        : 0;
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
              if (inScope(n)) {
                scan(n, !!dlg);
                if (n.nodeType === 1 && (signatureFilter || dlg)) watchShadowRoots(n);
              }
            });
          }
        } catch (e) {
          if (window.customUI.debug) console.warn("[custom-ui] filter skipped a node:", e);
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    // Observe shadow roots needed for signature filtering or more-info hiding.
    const originalAttachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function patchedAttachShadow(init) {
      const root = originalAttachShadow.call(this, init);
      if (root && !observedRoots.has(root) && (signatureFilter || ancestorDialog(root.host))) {
        observedRoots.add(root);
        observer.observe(root, { childList: true, subtree: true, characterData: true });
      }
      return root;
    };
    // Fallback rescan once a second: signature filtering on the states page when
    // enabled, plus template hiding in any more-info dialog currently open.
    setInterval(() => {
      try {
        if (onStatesPage() && signatureFilter) {
          scan(document.documentElement, false);
        }
        for (const dlg of moreInfoDialogs) {
          if (!dlg.isConnected) {
            moreInfoDialogs.delete(dlg);
            continue;
          }
          scan(dlg.shadowRoot || dlg, true);
        }
      } catch (e) {
        if (window.customUI.debug) console.warn("[custom-ui] fallback sweep skipped:", e);
      }
    }, 1000);
    if (onStatesPage() && signatureFilter) {
      scan(document.documentElement, false);
      watchShadowRoots(document.documentElement);
    }
  },

  isSignatureFilterEnabled() {
    try { return localStorage.getItem("customUiSignatureFilter") === "true"; } catch (e) { return false; }
  },

  isHa2027OrNewer(version) {
    const match = /^(\d{4})\.(\d{1,2})(?:\.|$)/.exec(version || "");
    if (!match) return false;
    const year = Number(match[1]);
    const minor = Number(match[2]);
    return year > 2027 || (year === 2027 && minor >= 1);
  },

  logStartupBanner() {
    console.groupCollapsed(
      `%c ${Name} ${Version} is installed \n%c ${Description} `,
      "color: gold; font-weight: bold; background: black",
      "color: white; background: steelblue"
    );
    console.log("Readme:", Url);
    console.groupEnd();
  },

  // Install all hooks
  installCustomHooks(host) {
    const version = host.hass?.config?.version;
    if (!this.isHa2027OrNewer(version)) {
      console.warn(
        `[custom-ui] ${Name} ${Version} requires Home Assistant 2027.1 or newer; ` +
        `found ${version || "unknown"}. No hooks were installed.`
      );
      return false;
    }
    if (!this.installStateView(host)) {
      console.warn("[custom-ui] Unsupported entity states provider. No hooks were installed.");
      return false;
    }
    this.installEntityCardStylingHook();
    this.installButtonCardStylingHook();
    this.installTileCardStylingHook();
    this.installStateBadgeStylingHook();
    this.installUiFilterHook();
    return true;
  },

  async init(timeout = 60000) {
    if (this.initDone) return;
    try {
      const main = await new Promise((resolve, reject) => {
        const intervalId = setInterval(() => {
          const main = this.lightOrShadow(document, "home-assistant");
          if (main?.hass?.states) {
            clearInterval(intervalId);
            clearTimeout(timeoutId);
            resolve(main);
          }
        }, 100);
        const timeoutId = setTimeout(() => {
          clearInterval(intervalId);
          reject(new Error("Timed out waiting for Home Assistant states"));
        }, timeout);
      });
      if (!this.installCustomHooks(main)) return;
      this.logStartupBanner();
      this.initDone = true;

      window.CUSTOM_UI_LIST = window.CUSTOM_UI_LIST || [];
      window.CUSTOM_UI_LIST.push({
        name: Name,
        version: `${Version} ${Description}`,
        url: Url
      });
    } catch (e) {
      console.error("[custom-ui] initialization failed", e);
    }
  },

  // Evaluate a template expression (compiled functions are cached per template body)
  computeTemplate(template, hass, entities, entity, attributes, attribute, state, pendingDependency) {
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
        while (this._templateCache.size > 500) {
          this._templateCache.delete(this._templateCache.keys().next().value);
        }
      }
      return fn(hass, entities, entity, attributes, attribute, state);
    } catch (e) {
      if (pendingDependency() !== undefined) return null;
      console.warn(`${e.name}: ${e.message} in custom-ui template ${functionBody}`);
      return null;
    }
  }
};

// Initialize the custom-ui component
window.customUI.init();
