# R02.5 · Live editing

Implementation on top of `dbdcf10`. **Personal Mac workflow accepted on 16 December 2026.**
See the [setup and permission model](../../mcp/README.md#live-editing).

## Operator run on Apple Silicon

The operator confirmed the Live installation after the image permission fix
and reported a 280 mm design with black knockout, a circular 35 LPI screen
at 22°, 100% fine-detail protection and wear restored to 40% after a change.

An independent local check confirmed that Codex pointed to `mcp/live.sh` and
the two PNG files were identical across all 1,079,738 bytes. Both encoded
3,307 × 2,101 pixels in RGBA8 with 11,811 pixels per metre on each axis
(approximately 300 ppi). All PNG chunk CRCs passed. This establishes repeatability
for this example. The settings come from the operator report. Print quality
and a full 450 × 500 mm Live export remain unverified.

## Local evidence

- `npm run verify` passed with Rust 1.85 and Node 22.23.3. Rust had 34 passing
  tests and two ignored fixture entry points. The TypeScript suite passed 45
  tests. Both the Review and Live DOM harnesses passed against a native Rust
  fixture, including automatic editing, manual input, revisions, history,
  PNG equality, duplicate suppression, pause, reconnect and stale requests.
- `npm run check:native` and `npm run test:batch` passed. Batch covered the
  full press, rotation, the pixel ceiling and output protection.
- `sh tests/live-launcher.sh` used simulated Podman commands to check replacement,
  scoped adapter removal, secret wiring, restart and switching back to Review.
  The Codex setup was exercised twice with a temporary profile and stub app start.

## Remaining integration checks

The operator ran the installed connector. The development sandbox could not
access the Podman socket or start Chromium to repeat the complete suite.

1. Run `npm run test:browser` and `sh mcp/verify-live.sh` on the Mac. Check the
   real adapter build, both editor transports, discovery, revocation and batch.
2. Use an isolated test profile and disposable data to check the real
   [Podman mounts and user mapping](https://docs.podman.io/en/latest/markdown/podman-run.1.html).
   Start in Review, attach the adapter, upgrade to Live, then switch back.
   Verify the original project survives and unrelated containers stay untouched.
3. In Codex, read the sample, edit and undo without a prompt, then redo.
   Verify thumbnails are unavailable until enabled and reset on design change.
   Check pause, client restart and conflicting edits in a second tab.
4. Save a full-press PNG through Live. Check exact pixels, alpha, density,
   memory, cancellation and retry. Confirm that the shared Mac folder supports
   hard links, existing files survive and repeated requests return one result.
   Record client versions and any permission prompts. Never expose a launch key.
