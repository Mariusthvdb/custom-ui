// === Meta ===
// Release build based on 20261203 (Mariusthvdb/custom-ui @ master).
// Changes vs 20261203 (verified bug fixes):
//   1. Entity card hook runs when _config OR hass changes (release required both),
//      and clears --state-icon-color when the entity has no icon_color.
//   2. Untemplated attribute/state fallback uses ?? instead of ||, so falsy
//      originals (0, "", false) are passed to templates correctly.
//   3. Templates evaluate in two passes over the merged states, so reading another
//      entity's templated attribute no longer depends on object key order.
//   Plus a behavior-neutral perf tweak: compiled template functions are cached
//   (the release re-runs new Function on every evaluation).
const Name = "Custom-ui";
const Version = "20261203-b";
const Description = "add attributes icon_color and templates";
const Url = "https://github.com/Mariusthvdb/custom-ui";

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

  // Debug logging follows this browser's own HA toggle (Settings > Tools > Debug
  // writes the localStorage "debugConnection" key), so each browser debugs independently.
  get debug() {
    try { return !!localStorage.getItem("debugConnection"); } catch (e) { return false; }
  },

  // Helper function to find an element either in shadowRoot or regular DOM
  lightOrShadow(elem, selector) {
    const root = elem?.renderRoot ?? elem?.shadowRoot ?? elem;
    return root?.querySelector(selector);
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

      if (value !== null) newAttributes[key] = value;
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
            const needsApply =
              !entity.untemplated_attributes ||
              templateKeys.some(
                templateKey =>
                  JSON.stringify(entity.attributes[templateKey]) !==
                  JSON.stringify(newEntity.attributes[templateKey])
              );

            if (needsApply) {
              states[key] = newEntity;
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

  // Install all hooks
  installCustomHooks() {
    this.installTemplateAttributesHook();
    this.installEntityCardStylingHook();
    this.installButtonCardStylingHook();
    this.installTileCardStylingHook();
    this.installStateBadgeStylingHook();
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
