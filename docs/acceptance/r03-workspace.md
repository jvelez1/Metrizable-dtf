# R03 · Workspace design review

17 December 2026 · Local working tree on `codex/r03-workspace`, based on `550f6cd`.
Tested offline HTML SHA-256 `eb10a48b532175450eca65442c725328f5706cd498827dc1376a4de0e2e0c181`.

## Decision

Open **Workspace** from the editor or use **Cmd/Ctrl + Shift + H**.
For a local demonstration, open the built `dist/index.html` with the fragment
`#workspace`. Normal startup keeps the editor and its Live connection available.

Lead with the four most recently opened designs. Keep Projects in the navigation
and directly below the gallery. The two paths use the same documents. This is
a workflow comparison by inspection and testing, without user timing data.

| Task | Home | Projects |
| --- | --- | --- |
| Resume Low Tide | Select the illustrated card | Open Coast Club, then Low Tide |
| Find another design for that collection | Search by project name | Open Coast Club to see Summit and Low Tide together |
| Import a standalone SVG | Import directly without naming a project | Import while inside a project to assign it there |
| Return after editing | Most recent card moves to the front | Selected collection and search stay in place |

This favors spontaneous artwork imports while keeping a collection useful for
repeat work. The editor keeps its canvas width. **Designs** lists everything in
the tab and Home search includes older designs. **Assets** starts a fresh design
from an original. **Recipes** applies settings to the current design as an undoable edit.

## Storage boundary

- Download a separate `.mdtf` for each design you want to keep. A download request
  cannot establish that the browser finished writing the file.
- The collection, project membership, ordering and other open designs live in this tab.
  Reloading clears them. Hosted mode still has one autosave slot. Confirm before
  switching away from your work and replacing that slot. File mode has no autosave.
- The working limit is 12 designs including examples and 72 MiB of distinct source
  buffers. These limits exclude other memory such as decoded pixels and history.
  User previews come from downsampling rendered canvases. Only bundled examples
  use inline SVG thumbnails.
- Opening Workspace suspends editor sharing. On return, Live can reconnect to the
  active design. Old targets cannot edit a newly selected design. No catalog access
  or additional MCP permissions were added.

## Evidence

- `npm run verify` passed. Rust 34 passed with two fixture entry points ignored by
  the unit runner. Built native and WASM, checked Svelte and TypeScript, built the
  offline editor and passed 45 Node tests plus the editor, Workspace, Review, Live
  and simulated launcher checks.
- `tests/workspace.ts` exercised editing Low Tide at 127 mm, switching to Summit,
  reopening with history, undo/redo, grid/list, clearing search, a refused SVG,
  importing Águila.svg outside a project, downloading its editable copy, searching
  past the four recent items, creating and assigning a project, reusing an original,
  applying a recipe, language switching and focus return.
- The native host test checked that autosave finished, cancel kept a 47 mm edit,
  Live returned `not_shared` while browsing and an old undo target was rejected after switching.
- `npm run check:native` and `npm run test:batch` passed, including full press size
  in both orientations. No production algorithms or storage schema changed.
- Safari on macOS, offline file mode. Edited Low Tide to 174 mm, opened Summit at
  280 mm and recovered Low Tide at 174 mm in the selected collection. Verified the
  reload warning. After moving the badge below the artwork, inspected all four
  cards and opened and cancelled the native file chooser.

Playwright browser processes could not start in this sandbox. The installed Podman
app and its data were left alone. Before general release repeat browser acceptance
and hosted recovery against disposable containers. R04 owns durable multi-design
storage, migration, backup and recovery. No physical print was evaluated here.
