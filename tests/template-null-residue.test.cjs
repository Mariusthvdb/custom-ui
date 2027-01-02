const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadCustomUI() {
  const filename = path.join(__dirname, '..', 'custom-ui.js');
  const source = fs.readFileSync(filename, 'utf8').replace('window.customUI.init();', 'void 0;');
  const warnings = [];
  const context = {
    window: {},
    console: {
      log() {},
      warn(...args) { warnings.push(args); },
      error() {},
      group() {},
      groupCollapsed() {},
      groupEnd() {},
    },
    localStorage: { getItem() { return null; } },
    document: {},
    customElements: { whenDefined: () => Promise.resolve(), get: () => undefined },
    location: { pathname: '/' },
    Element: function Element() {},
    setInterval: () => 1,
    clearInterval() {},
    setTimeout: () => 2,
    clearTimeout() {},
    queueMicrotask: (fn) => queueMicrotask(fn),
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return { customUI: context.window.customUI, warnings };
}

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

function nullStates(rawValue) {
  const attributes = {
    templates: {
      x: "return entities['sensor.b'].attributes.x === 'derived-B' ? null : 'first-A';",
    },
  };
  if (rawValue !== undefined) attributes.x = rawValue;
  return [
    entity('sensor.a', '1', attributes),
    entity('sensor.b', '1', { x: 'raw-B', templates: { x: "return 'derived-B';" } }),
  ];
}

test('null removes first-pass residue when the raw attribute is absent', () => {
  const { customUI } = loadCustomUI();
  const states = nullStates(undefined);
  const output = evaluate(customUI, states);
  assert.equal(value(output, 'sensor.a'), undefined);
  assert.equal(states[0].attributes.x, undefined);
});

test('null restores the raw attribute instead of retaining first-pass residue', () => {
  const { customUI } = loadCustomUI();
  const states = nullStates('raw-A');
  const output = evaluate(customUI, states);
  assert.equal(value(output, 'sensor.a'), 'raw-A');
  assert.equal(states[0].attributes.x, 'raw-A');
});

test('partial null preserves raw values and applies other derived attributes', () => {
  const { customUI } = loadCustomUI();
  const output = evaluate(customUI, [
    entity('sensor.a', '1', {
      x: 'raw-X',
      y: 'raw-Y',
      templates: {
        x: "return entities['sensor.b'].attributes.x === 'derived-B' ? null : 'first-X';",
        y: "return 'derived-Y';",
      },
    }),
    entity('sensor.b', '1', { x: 'raw-B', templates: { x: "return 'derived-B';" } }),
  ]);
  assert.equal(value(output, 'sensor.a', 'x'), 'raw-X');
  assert.equal(value(output, 'sensor.a', 'y'), 'derived-Y');
});

test('direct own-attribute dependency behavior is unchanged', () => {
  const { customUI } = loadCustomUI();
  const output = evaluate(customUI, [
    entity('sensor.a', '1', {
      a: 'raw-A',
      b: 'raw-B',
      templates: {
        a: "return 'derived-A';",
        b: "return entity.attributes.a + '-B';",
      },
    }),
  ]);
  assert.equal(value(output, 'sensor.a', 'a'), 'derived-A');
  assert.equal(value(output, 'sensor.a', 'b'), 'derived-A-B');
});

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

test('cycle results are unchanged by null handling', () => {
  const makeStates = () => [
    entity('sensor.a', '1', {
      x: 'raw-A',
      templates: { x: "return 'A[' + entities['sensor.b'].attributes.x + ']';" },
    }),
    entity('sensor.b', '1', {
      x: 'raw-B',
      templates: { x: "return 'B[' + entities['sensor.a'].attributes.x + ']';" },
    }),
  ];
  const { customUI } = loadCustomUI();
  const forwardStates = makeStates();
  const reverseStates = makeStates().reverse();
  const forward = evaluate(customUI, forwardStates);
  const reverseInput = Object.fromEntries(reverseStates.map((item) => [item.entity_id, item]));
  const reverse = customUI.evaluateTemplates(
    { states: reverseInput },
    reverseInput,
    new Set(reverseStates.map((item) => item.entity_id)),
    { ...reverseInput }
  );
  assert.deepEqual(
    { a: value(forward, 'sensor.a'), b: value(forward, 'sensor.b') },
    { a: 'A[B[raw-A]]', b: 'B[A[B[raw-A]]]' }
  );
  assert.deepEqual(
    { a: value(reverse, 'sensor.a'), b: value(reverse, 'sensor.b') },
    { a: 'A[B[A[raw-B]]]', b: 'B[A[raw-B]]' }
  );
});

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
