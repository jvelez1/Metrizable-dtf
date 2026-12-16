# Issue #6 · autosave, conflicts and recovery

**Reviewed for checkpoint 7.** Every check in #6 passed with this branch combined with #28 and #29. The integration checks below distinguish the subsequent changes from the earlier container run.

Tested on 15 December 2026 on an Apple M5 Pro with macOS 26.6.2, Node 22.23.3, Rust 1.85 and headless Chromium 148. Podman client 6.1.0, server 6.0.2. The base was main at 69ec1ab plus this branch. The container runs also included the branches of #28 and #29. Only synthetic artwork and disposable data were used.

## What each kind of evidence covers

| Kind | What ran | What it does not show |
| --- | --- | --- |
| Automated | Real Chromium and the real Rust service on macOS. The test redirects its data path, key path and port to a temporary folder. HTTP, revision and file code is unchanged. | Containers |
| Real image | The same steps in disposable rootless containers, with the image built from `Containerfile` and the launcher's restrictions. Each had its own name, volume, secret and port 8080. | The launcher |
| Launcher | `Start.command` from #29 with five values redirected: container name, image tag, key folder, host port and the browser call. The readiness message still said port 3847. First launch, stop, relaunch and `--build` ran with an import, edits, saves and exports. This was a one-off script. | Finder, the default browser and the owner's `romy-dtf` container, which was left alone |
| Simulated | The lost reply, the busy service, the unreadable and the damaged project are provoked by the test. | |

For the offline check, macOS denied every connection from the launcher and the browser except to the Mac itself. A request to github.com failed under the same rule. The Mac and the virtual machine stayed connected, so a run with Wi-Fi off is still a useful last look.

A listing before and after the image run showed the same other containers, start times, volumes, secrets and `romy-dtf` image. The test containers, volumes, secrets and image were removed.

## Results

Every row passed on macOS and in containers, except the launcher, which only runs with containers.

| Check from #6 | Result |
| --- | --- |
| Reload | Original bytes, dimensions, settings, pixels, undo and redo return. The autosaved project and the downloaded copy are identical files. Reloading writes nothing. |
| Closing early | Closing before the autosave finishes asks first. |
| Two tabs | The stale tab is warned and never overwrites, even after more edits or a new import. Its work downloads, reopens and saves. If both save at once, one wins and the other is warned. |
| Stopped app | Edits stay in the tab and can be downloaded. Closing asks first. Autosave resumes by itself when the app returns. |
| Restart | Project and key remain. A stale tab still cannot overwrite newer work afterwards. |
| Forced stop | Ten forced stops during 24 MB saves always left a complete project. On macOS about half had finished the new save. In containers all ten kept the previous one, so that run did not show a stop after the write. |
| Replacement | The project remains. The old key is refused for reading, saving and rendering. The new link opens the project. The old tab keeps its edits for download and cannot store the sample over the project. |
| Update | A project autosaved by the first release, e982020, opens with the same artwork, settings and history. Opening does not rewrite it, and it saves without loss. |
| Damaged stored project | The sample appears and is never saved over the damaged file. The file downloads intact. The user must request a download before starting again. The browser cannot confirm that the file reached disk. |
| Project that cannot be read | Nothing replaces it, and a reload recovers it. |
| Offline | The launcher, import, edit, save and export work without internet. The page made no outside request. |
| Launcher | The project survived stop, relaunch and `--build`. `--build` changed the key. The old key got 401 and the new link opened the project. Neither key appeared in the container log. |
| Private backup | The copy opens with the same pixels in an empty, isolated installation and in file mode. |

With the conflict check removed, the four tests that involve a stale tab fail.

## Defects found and fixed

None of these lost a stored project. The changes are in `src/service.ts`, `src/App.svelte` and `src/strings.ts`.

| Before | Now |
| --- | --- |
| One refused connection ended autosave. The service refuses a fifth connection, and a restart refuses all. | The tab tries again for about four seconds. If that fails it says so and keeps trying every few seconds until it saves. |
| If the reply to a save was lost, autosave ended. | The save is repeated. If the first one was stored, the tab recognises it. |
| After a restart, an open tab reported that another tab had saved changes. | It continues if the stored project is the one it last loaded or sent. Anything else is still a conflict. |
| A new link pasted into an open tab left the key in the address bar and the tab without access. | The key is removed and the page reloads. Unsaved edits ask first. |
| Any failure while restoring asked for a new launcher link. | Only a refused key does. Otherwise the tab says that the project could not be read and was not changed. |
| A damaged stored project showed a message about autosave. There was no way to get the file or to save again. | **Recover** downloads the stored file and then allows starting again. |
| A tab with an expired key said only that autosave failed. | It says that access expired and to download a copy before reopening. |

The original persistence changes kept the service requests and stored file format intact. `tests/service.test.ts` used to count a new revision with identical content as a conflict. It now uses different content.

## Open findings

1. **Autosave keeps one project.** Opening another design replaces it after a confirmation. Downloaded copies are the only protection against deleting the volume or the Podman machine.
2. **The recovered damaged file may not open.** The editor returns the stored bytes as they are and does not repair them.
3. Safari, Firefox and a visible browser were not tested.

## Run it again

```sh
npm run verify
node --import tsx tests/persistence.ts
# Same steps in disposable containers on port 8080
PODMAN_IMAGE=localhost/romy-dtf:0.1.0 node --import tsx tests/persistence.ts
```

It needs `cargo` and Playwright Chromium. `ONLY=tabs,restart` limits the steps. The container mode never uses the `romy-dtf` container, its volume or its key. It removes only what it created.

The fixture `tests/fixtures/v1-e982020.mdtf` was autosaved by the editor built from e982020 with synthetic artwork. SHA-256 `728100c5ea2bd50c227c6c44cc3afe9a8caea1eecb28944776ce76cd1f3a1dc3`. Do not regenerate it with newer code.

## Integration review

Revision 7831517 includes main through 7f9f489. It fingerprints all stored bytes when reconciling a revision conflict. A damaged payload can retain its original trailing digest. The client now resolves an interrupted write before sending subsequent edits. The recovery dialog warns that pending edits may replace the stored file immediately.

`npm run verify` passed. A temporary harness connected two instances of the actual client to the Rust request handler via pipes and a disposable data folder. It checked the e982020 fixture, stale writes, a changed revision after restart, a missing reply, five failed saves, reconnection, damaged bytes with an unchanged trailing digest, recovery and key rotation. The previous reader at 6d6fa1d opened both confirmed and undone projects. The current reader also preserved the exact undo position.

This run simulated revision changes and key rotation and used no network sockets. Podman and Playwright were unavailable during this final review. To repeat the full browser and container checks, use the commands above with an image rebuilt from the reviewed revision. A Finder run with Wi-Fi off is optional.
