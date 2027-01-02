const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sourcePath = path.join(__dirname, '..', 'custom-ui.js');

function load({ flag = null, storageThrows = false } = {}) {
  const source = fs.readFileSync(sourcePath, 'utf8').replace('window.customUI.init();', 'void 0;');
  const calls = { log: [], warn: [], error: [], groupCollapsed: [] };
  const intervals = [];
  const context = {
    window: {},
    console: {
      log: (...args) => calls.log.push(args),
      warn: (...args) => calls.warn.push(args),
      error: (...args) => calls.error.push(args),
      groupCollapsed: (...args) => calls.groupCollapsed.push(args),
      group() {},
      groupEnd() {},
    },
    localStorage: {
      getItem(key) {
        if (storageThrows) throw new Error('storage disabled');
        return key === 'customUiSignatureFilter' ? flag : null;
      },
    },
    document: {},
    customElements: { whenDefined: () => Promise.resolve(), get: () => undefined },
    location: { pathname: '/' },
    Element: function Element() {},
    setInterval: (fn) => { intervals.push(fn); return intervals.length; },
    clearInterval() {},
    setTimeout: () => 2,
    clearTimeout() {},
    queueMicrotask: (fn) => queueMicrotask(fn),
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return { customUI: context.window.customUI, window: context.window, calls, warnings: calls.warn, intervals, context };
}

const loadCustomUI = load;

function stubHooks(customUI, providerResult = true) {
  const order = [];
  for (const name of [
    'installStateView',
    'installEntityCardStylingHook',
    'installButtonCardStylingHook',
    'installTileCardStylingHook',
    'installStateBadgeStylingHook',
    'installUiFilterHook',
  ]) {
    customUI[name] = () => {
      order.push(name);
      return name === 'installStateView' ? providerResult : undefined;
    };
  }
  return order;
}

test('HA version guard accepts 2027.1+ and rejects older or malformed versions', () => {
  const { customUI } = load();
  const cases = [
    ['2026.12.3', false], ['2027.0.9', false], ['garbage', false], ['', false],
    ['2027.1', true], ['2027.1.0b0', true], ['2027.1.0b12', true],
    ['2027.1.0', true], ['2027.2.0', true], ['2028.0.0', true],
  ];
  for (const [version, expected] of cases) {
    assert.equal(customUI.isHa2027OrNewer(version), expected, version);
  }
});

test('signature filter is default-off, exact-match, and fails closed on storage errors', () => {
  assert.equal(load().customUI.isSignatureFilterEnabled(), false);
  assert.equal(load({ flag: 'true' }).customUI.isSignatureFilterEnabled(), true);
  for (const flag of ['false', '1', 'yes']) {
    assert.equal(load({ flag }).customUI.isSignatureFilterEnabled(), false);
  }
  assert.equal(load({ storageThrows: true }).customUI.isSignatureFilterEnabled(), false);
});

test('older HA and unsupported providers install no hooks', () => {
  const older = load();
  const olderOrder = stubHooks(older.customUI);
  assert.equal(older.customUI.installCustomHooks({ hass: { config: { version: '2026.12.3' }, states: {} } }), false);
  assert.deepEqual(olderOrder, []);
  assert.match(older.calls.warn[0][0], /requires Home Assistant 2027\.1 or newer/);

  const unsupported = load();
  const unsupportedOrder = stubHooks(unsupported.customUI, false);
  assert.equal(unsupported.customUI.installCustomHooks({ hass: { config: { version: '2027.1.0' }, states: {} } }), false);
  assert.deepEqual(unsupportedOrder, ['installStateView']);
  assert.match(unsupported.calls.warn[0][0], /Unsupported entity states provider/);
});

test('supported host installs hooks in the expected order', () => {
  const env = load();
  const order = stubHooks(env.customUI);
  assert.equal(env.customUI.installCustomHooks({ hass: { config: { version: '2027.1.0b0' }, states: {} } }), true);
  assert.deepEqual(order, [
    'installStateView',
    'installEntityCardStylingHook',
    'installButtonCardStylingHook',
    'installTileCardStylingHook',
    'installStateBadgeStylingHook',
    'installUiFilterHook',
  ]);
});

test('initialization banners and registers only after successful hook installation', async () => {
  const refused = load();
  refused.customUI.lightOrShadow = () => ({ hass: { states: {} } });
  refused.customUI.installCustomHooks = () => false;
  const refusedPromise = refused.customUI.init();
  refused.intervals[0]();
  await refusedPromise;
  assert.equal(refused.customUI.initDone, undefined);
  assert.equal(refused.window.CUSTOM_UI_LIST, undefined);
  assert.equal(refused.calls.groupCollapsed.length, 0);

  const accepted = load();
  accepted.customUI.lightOrShadow = () => ({ hass: { states: {} } });
  accepted.customUI.installCustomHooks = () => true;
  const acceptedPromise = accepted.customUI.init();
  accepted.intervals[0]();
  await acceptedPromise;
  assert.equal(accepted.customUI.initDone, true);
  assert.equal(accepted.calls.groupCollapsed.length, 1);
  assert.equal(accepted.window.CUSTOM_UI_LIST.length, 1);
  const expected = vm.runInContext(
    '({ name: Name, version: `${Version} ${Description}`, url: Url })',
    accepted.context
  );
  assert.equal(accepted.window.CUSTOM_UI_LIST[0].name, expected.name);
  assert.equal(accepted.window.CUSTOM_UI_LIST[0].version, expected.version);
  assert.equal(accepted.window.CUSTOM_UI_LIST[0].url, expected.url);
});

test('compiled template cache remains capped at 500', () => {
  const { customUI } = load();
  customUI._templateCache = new Map(
    Array.from({ length: 500 }, (_, index) => [`body-${index}`, () => index])
  );
  const result = customUI.computeTemplate('return 1;', {}, {}, {}, {}, undefined, '1');
  assert.equal(result, 1);
  assert.equal(customUI._templateCache.size, 500);
});

test('media-source resolution refreshes once and then uses the cached signed URL', async () => {
  const { customUI } = load();
  let refreshes = 0;
  customUI._refreshTemplates = () => { refreshes += 1; };
  const hass = {
    callWS: async () => ({ url: '/media/test.jpg?authSig=test', mime_type: 'image/jpeg' }),
  };
  assert.equal(customUI.maybeResolveMediaSource('media-source://test', hass), null);
  assert.equal(customUI._mediaSourcePending.size, 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(customUI._mediaSourcePending.size, 0);
  assert.equal(customUI._mediaSourceCache.size, 1);
  assert.equal(customUI._mediaSourceApplied.size, 1);
  assert.equal(refreshes, 1);
  assert.equal(
    customUI.maybeResolveMediaSource('media-source://test', hass),
    '/media/test.jpg?authSig=test'
  );
  assert.equal(refreshes, 1);
});

test('media-source cache remains capped at 500 with one churn warning', async () => {
  const { customUI, calls } = load();
  const hass = {
    callWS: async ({ media_content_id }) => ({
      url: `/media/${encodeURIComponent(media_content_id)}?authSig=test`,
      mime_type: 'image/jpeg',
    }),
  };
  for (let index = 0; index < 501; index += 1) {
    await customUI.resolveMediaSource(hass, `media-source://${index}`);
  }
  assert.equal(customUI._mediaSourceCache.size, 500);
  assert.equal(calls.warn.filter((args) => String(args[0]).includes('over 500 distinct media-source URIs')).length, 1);
});

test('failed media resolutions are negatively cached and bounded at 200', async () => {
  const { customUI, calls } = load();
  customUI.resolveMediaSource = async () => { throw new Error('failed'); };
  for (let index = 0; index < 201; index += 1) {
    customUI.maybeResolveMediaSource(`media-source://${index}`, {});
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(customUI._mediaSourcePending.size, 0);
  assert.equal(customUI._mediaSourceRetryNotBefore.size, 200);
  assert.equal(calls.warn.filter((args) => String(args[0]).includes('could not resolve media-source')).length, 201);
});

function textParent(editable) {
  return {
    nodeType: 1,
    tagName: 'DIV',
    isContentEditable: false,
    classList: { contains: (name) => editable && name === 'cm-content' },
    parentElement: null,
    getRootNode: () => null,
  };
}

test('signature redaction edits plain text but leaves CodeMirror text untouched', () => {
  const { customUI } = load();
  const plain = { nodeType: 3, nodeValue: '/media/x.jpg?authSig=test', parentElement: textParent(false) };
  assert.equal(customUI.redactSignaturesInTree(plain), 1);
  assert.equal(plain.nodeValue, '/media/x.jpg');

  const editable = { nodeType: 3, nodeValue: '/media/x.jpg?authSig=test', parentElement: textParent(true) };
  assert.equal(customUI.redactSignaturesInTree(editable), 0);
  assert.equal(editable.nodeValue, '/media/x.jpg?authSig=test');
});

function templateRow(editable) {
  const row = { nodeType: 1, tagName: 'DIV', style: { display: '' }, childNodes: [], parentElement: null, getRootNode: () => null };
  const label = {
    nodeType: 1,
    tagName: 'DIV',
    classList: { contains: () => false },
    childNodes: [],
    parentElement: row,
    getRootNode: () => null,
    closest: () => null,
  };
  const value = { nodeType: 1, tagName: 'DIV', classList: { contains: () => false }, childNodes: [], parentElement: row, getRootNode: () => null };
  label.childNodes = [{ nodeType: 3, nodeValue: 'templates', parentElement: label }];
  row.childNodes = [label, value];
  const editor = {
    nodeType: 1,
    tagName: 'DIV',
    isContentEditable: false,
    classList: { contains: (name) => editable && name === 'cm-content' },
    childNodes: [row],
    parentElement: null,
    getRootNode: () => null,
  };
  row.parentElement = editor;
  return { row, editor };
}

test('template hiding works in normal Details and leaves CodeMirror untouched', () => {
  const { customUI } = load();
  const normal = templateRow(false);
  assert.equal(customUI.hideAttributesInTree(normal.editor), 1);
  assert.equal(normal.row.style.display, 'none');

  const editable = templateRow(true);
  assert.equal(customUI.hideAttributesInTree(editable.editor), 0);
  assert.equal(editable.row.style.display, '');
});

function entity(entityId, state, attributes) {
  return {
    entity_id: entityId,
    state,
    attributes,
    last_changed: '2027-01-01T00:00:00Z',
    last_updated: '2027-01-01T00:00:00Z',
    context: { id: entityId },
  };
}

function evaluate(customUI, states) {
  const input = Object.fromEntries(states.map((item) => [item.entity_id, item]));
  const keys = new Set(states.map((item) => item.entity_id));
  return customUI.evaluateTemplates({ states: input }, input, keys, { ...input });
}

function value(output, entityId, key = 'x') {
  return output[entityId]?.attributes?.[key];
}

class FakeHub {
  constructor(view) {
    if (view) {
      Object.assign(this, view);
      return;
    }
    this.states = new Map();
    this.ready = true;
    this.listeners = [];
  }

  subscribe(listener) {
    this.listeners.push(listener);
    return () => {};
  }
}

test('alias self-reference remains stable', () => {
  const { customUI } = loadCustomUI();
  const output = evaluate(customUI, [
    entity('sensor.a', '1', {
      templates: { x: "return (attributes.x || 'start') + '|' + state;" },
    }),
  ]);
  assert.equal(value(output, 'sensor.a'), 'start|1');
});

test('cross-entity second-pass behavior is preserved', () => {
  const { customUI } = loadCustomUI();
  const output = evaluate(customUI, [
    entity('sensor.a', '1', {
      templates: { x: "return entities['sensor.b'].attributes.x + '-A';" },
    }),
    entity('sensor.b', '1', {
      x: 'raw-B',
      templates: { x: "return 'derived-B';" },
    }),
  ]);
  assert.equal(value(output, 'sensor.a'), 'derived-B-A');
});

test('template evaluation count remains two passes', () => {
  const { customUI } = loadCustomUI();
  const original = customUI.maybeApplyTemplateAttributes;
  let calls = 0;
  customUI.maybeApplyTemplateAttributes = function (...args) {
    calls += 1;
    return original.apply(this, args);
  };
  evaluate(customUI, [
    entity('sensor.a', '1', { templates: { x: "return 'value';" } }),
  ]);
  assert.equal(calls, 2);
});

test('template errors preserve raw values and warnings', () => {
  const { customUI, warnings } = loadCustomUI();
  const output = evaluate(customUI, [
    entity('sensor.a', '1', {
      x: 'raw-A',
      templates: { x: 'return missingVariable;' },
    }),
  ]);
  assert.equal(value(output, 'sensor.a'), 'raw-A');
  assert.equal(warnings.length, 2);
  assert.match(warnings[0][0], /missingVariable/);
});

test('incremental updates preserve cross-entity results and raw state', () => {
  const { customUI } = loadCustomUI();
  const hub = new FakeHub();
  const collection = { state: null };
  const connection = { _ent: collection };
  const provider = { value: hub, setValue(next) { this.value = next; } };
  let contextConnections = 0;
  const host = {
    hass: { config: { version: '2027.1.0b0' }, connection, states: collection },
    __entityStatesHubProvider: provider,
    __lazyContextProviders: {
      states: { setConnection: () => { contextConnections += 1; } },
    },
  };
  const numberId = 'input_number.test_icon';
  const buttonId = 'input_button.test_icon';
  const numberAttributes = () => ({
    test_self: 'start',
    templates: { test_self: "return attributes.test_self + '|' + state;" },
  });
  const buttonAttributes = () => ({
    templates: {
      icon: "const value = Number(entities['input_number.test_icon'].state); if (value === 1) return 'mdi:numeric-1'; if (value === 2) return 'mdi:numeric-2'; return 'mdi:numeric-0';",
    },
  });
  hub.states.set(numberId, entity(numberId, '1.0', numberAttributes()));
  hub.states.set(buttonId, entity(buttonId, 'unknown', buttonAttributes()));
  assert.equal(customUI.installStateView(host), true);
  assert.equal(contextConnections, 1);
  assert.equal(collection.state[buttonId].attributes.icon, 'mdi:numeric-1');
  assert.equal(collection.state[numberId].attributes.test_self, 'start|1.0');
  assert.equal(hub.states.get(numberId).attributes.test_self, 'start');
  assert.equal(hub.states.get(buttonId).attributes.icon, undefined);

  const changedNumber = entity(numberId, '2.0', numberAttributes());
  hub.states.set(numberId, changedNumber);
  const changed = new Map([[numberId, changedNumber]]);
  for (const listener of [...hub.listeners]) {
    listener(hub.states, { replace: false, changed });
  }
  assert.equal(collection.state[buttonId].attributes.icon, 'mdi:numeric-2');
  assert.equal(collection.state[numberId].attributes.test_self, 'start|2.0');
  assert.equal(hub.states.get(numberId).attributes.test_self, 'start');
  assert.equal(hub.states.get(buttonId).attributes.icon, undefined);
});

test('media-source dependencies preserve resolved values and raw input', () => {
  const { customUI } = loadCustomUI();
  customUI.maybeResolveMediaSource = (input) =>
    input === 'media-source://test' ? '/media/test.jpg?authSig=test' : input;
  const states = [
    entity('sensor.a', '1', {
      templates: { entity_picture: "return 'media-source://test';" },
    }),
    entity('sensor.b', '1', {
      templates: { copied_picture: "return entities['sensor.a'].attributes.entity_picture;" },
    }),
  ];
  const output = evaluate(customUI, states);
  assert.equal(value(output, 'sensor.a', 'entity_picture'), '/media/test.jpg?authSig=test');
  assert.equal(value(output, 'sensor.b', 'copied_picture'), '/media/test.jpg?authSig=test');
  assert.equal(states[0].attributes.entity_picture, undefined);
  assert.equal(states[1].attributes.copied_picture, undefined);
});
