# Behavioral tests

Run the suite from the repository root:

```sh
node --test tests/*.test.cjs
```

The suite uses Node's built-in test runner with VM/DOM mocks and runs in the Validate workflow. Its 17 tests are ordered by function and importance:

These are regression tests, not proof of a bug or real-HA compatibility. Every bug fix or runtime behavior change must also provide the real HA version, failing configuration, actual/expected result, and before/after evidence required by the [PR template](../.github/PULL_REQUEST_TEMPLATE.md). Include evaluation counts when evaluation behavior changes.

**Mock-only or synthetic evidence may supplement that proof, but cannot replace it.**

### Compatibility and initialization

1. HA version guard accepts HA 2027.1+ and rejects older or malformed versions.
2. Older HA versions and unsupported providers install no hooks.
3. Supported hosts install hooks in the expected order.
4. Initialization banners and `CUSTOM_UI_LIST` registration occur only after successful initialization.

### Raw-state protection and core behavior

5. Signature redaction edits plain text but leaves CodeMirror/raw editors untouched.
6. Template hiding works in normal Details and leaves CodeMirror/raw editors untouched.
7. Template errors preserve raw values and warnings.
8. Incremental updates preserve cross-entity results and raw state.
9. Cross-entity second-pass behavior is preserved.
10. Template evaluation remains at two passes.
11. Alias self-reference remains stable.
12. Media-source resolution refreshes once and then uses the cached signed URL.
13. Media-source dependencies preserve resolved values and raw input.
14. Signature filtering is off by default, accepts only `"true"`, and fails closed on storage errors.

### Resource limits

15. The compiled-template cache remains capped at 500 entries.
16. The media-source cache remains capped at 500 with one churn warning.
17. Failed media resolutions are negatively cached and bounded at 200.
