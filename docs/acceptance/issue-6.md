# Issue #6 · autosave, conflicts and recovery

**Status: pending.** The tests and fixes are ready. Final acceptance needs the image and launcher from #4, the backend from #5 and one run with the Mac disconnected from the internet.

Tested on 15 December 2026 on an Apple M5 Pro with macOS 26.6.2, Node 22.23.3, Rust 1.85 and headless Chromium 148. Podman client 6.1.0, server 6.0.2. The base was main at ae75aca plus this branch. Only synthetic artwork and disposable data were used.

## What each kind of evidence covers

| Kind | What ran | What it does not show |
| --- | --- | --- |
| Automated | Real Chromium and the real Rust service on macOS. The test redirects its data path, key path and port to a temporary folder. HTTP, revision and file code is unchanged. Also passed with the backend from #28. | Containers |
| Preliminary container | The same steps in disposable rootless containers with the launcher's restrictions, `--init`, and their own name, volume, secret and port 8080. | The image was not built from `Containerfile`. It held the same Rust source compiled for Linux on the Mac, and this branch's editor, on Alpine. `Start.command` was not used. |
| Simulated | The lost reply, the busy service and the damaged project are provoked by the test. "Offline" means that no name resolves in the browser. | A Mac without internet |
| Real acceptance | Not done | See [Remaining steps](#remaining-steps) |

No container was built or run from the project's `Containerfile`, because the shared virtual machine had about 950 MB available and #4 was working in it. A listing before and after the container run showed the same other containers, start times, volumes and secrets. The test image was removed.

## Results

Every row passed in both the automated and the preliminary container runs.

| Check from #6 | Result |
| --- | --- |
| Reload | Original bytes, dimensions, settings, pixels, undo and redo return. The autosaved project and the downloaded copy are identical files. Reloading writes nothing. |
| Closing early | Closing before the autosave finishes asks first. |
| Two tabs | The stale tab is warned and never overwrites, even after more edits or a new import. Its work downloads, reopens and saves. If both save at once, one wins and the other is warned. |
| Stopped app | Edits stay in the tab and can be downloaded. Closing asks first. |
| Restart | Project and key remain. A stale tab still cannot overwrite newer work afterwards. |
| Forced stop | Ten forced stops during 24 MB saves always left a complete project. On macOS about half had finished the new save. In containers all ten kept the previous one, so that run did not show a stop after the write. |
| Replacement | The project remains. The old key is refused for reading, saving and rendering. The new link opens the project. The old tab keeps its edits for download and cannot store the sample over the project. |
| Update | A project autosaved by the first release, e982020, opens with the same artwork, settings and history. Opening does not rewrite it, and it saves without loss. |
| Damaged stored project | The sample appears and is never saved over the damaged file. |
| Offline | After a relaunch, import, edit, save and export work. No request left the Mac. |
| Private backup | The copy opens with the same pixels in an empty, isolated installation and in file mode. |

With the conflict check removed, the four tests that involve a stale tab fail.

## Defects found and fixed in `src/service.ts`

None of these lost a stored project. Each one stopped autosave in the open tab until it was reloaded.

| Before | Now |
| --- | --- |
| One refused connection ended autosave. The service refuses a fifth connection, and a restart refuses all. | The tab tries again for about four seconds. |
| If the reply to a save was lost, autosave ended. | The save is repeated. If the first one was stored, the tab recognises it. |
| After a restart, an open tab reported that another tab had saved changes. | It continues if the stored project is the one it last loaded or sent. Anything else is still a conflict. |
| A new link pasted into an open tab left the key in the address bar and the tab without access. | The key is removed and the page reloads. Unsaved edits ask first. |
| Any failure while restoring asked for a new launcher link. | Only a refused key does. |

The project format, the service requests and the stored file are unchanged. `tests/service.test.ts` used to count a new revision with identical content as a conflict. It now uses different content.

## Open findings

1. **Autosave does not resume after a longer outage.** Once the retries end, the tab shows "Could not autosave. Download a project copy." and does not try again, even when the app is back. Confirmed. The edits remain in the tab and closing asks first. Download a copy, reload and open it. The fix belongs in `saveLater()` in `src/App.svelte`, which is shared.
2. **A damaged stored project has a misleading message.** The editor shows the sample and asks to download a copy, which would be a copy of the sample. The editor offers no way to download the damaged file or start again. This also needs `src/App.svelte`.
3. **Autosave keeps one project.** Opening another design replaces it after a confirmation. Downloaded copies are the only protection against deleting the volume or the Podman machine.
4. **An expired key shows the general autosave message** until the tab is reloaded. This also needs `src/App.svelte`.
5. Safari, Firefox and a visible browser were not tested.

## Run it again

```sh
npm run verify
node tests/persistence.mjs
# Same steps in disposable containers on port 8080
PODMAN_IMAGE=localhost/romy-dtf:0.1.0 node tests/persistence.mjs
```

It needs `cargo` and Playwright Chromium. `ONLY=tabs,restart` limits the steps. The container mode never uses the `romy-dtf` container, its volume or its key. It removes only what it created.

The fixture `tests/fixtures/v1-e982020.mdtf` was autosaved by the editor built from e982020 with synthetic artwork. SHA-256 `728100c5ea2bd50c227c6c44cc3afe9a8caea1eecb28944776ce76cd1f3a1dc3`. Do not regenerate it with newer code.

## Remaining steps

1. Merge #4 and #5, then build the image from `Containerfile` with this branch.
2. Run the container command above against that image.
3. With disposable data only, go through `Start.command`: first launch, stop, relaunch and `--build`. Confirm that the project remains and the old link is refused. The launcher has one fixed volume, so do this before any real project exists in it, or after backing it up.
4. Disconnect the Mac from the internet. Relaunch from the local image, import, edit, save and export.
5. Record the results here and review checkpoint 7.
