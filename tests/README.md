# Behavioral tests

Run the suite from the repository root:

```sh
node --test tests/*.test.cjs
```

The suite uses Node's built-in test runner with VM/DOM mocks. It protects existing behavior across guards, initialization, templates, media-source handling, cache bounds, DOM filtering, and raw-state preservation. CI runs it in the Validate workflow.

These are regression tests, not proof of a bug or real-HA compatibility. Every bug fix or runtime behavior change must also provide the real HA version, failing configuration, actual/expected result, and before/after evidence required by the [PR template](../.github/PULL_REQUEST_TEMPLATE.md). Include evaluation counts when evaluation behavior changes.

Mock-only or synthetic evidence may supplement that proof, but cannot replace it.
