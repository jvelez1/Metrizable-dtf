# Issue #4 · rootless Podman on Apple Silicon

Tested on 15 December 2026 from `main` at ae75aca plus the fixes in aafac5d. Review fixes followed in e0e5752 and are covered under [Review fixes](#review-fixes).

**Result.** RomyDTF builds, launches, stops and restarts under rootless Podman on a real Mac. It was first accepted in a separate test machine because the owner's 2 GiB machine had too little free memory to build. With the owner's approval that machine was then raised to 4 GiB, where the launcher built the image and started the app beside the other containers.

## Environment

| Item | Owner's machine | Disposable test machine |
| --- | --- | --- |
| Host | Apple M5 Pro, 64 GB, macOS 26.6.2, arm64 | Same |
| Podman | 6.1.0, rootless | Same |
| VM | `podman-machine-default`, libkrun, 9 CPUs, 2 GiB, later 4 GiB, Fedora 44 | `podman-machine-default`, applehv, 4 CPUs, 4 GiB |
| Other containers | Six running. Stopped once for the approved memory change, then started again | None |
| Used for | Memory refusal, launch, browser opening, restart, final build | Full builds, failure paths, offline start, persistence |

The test machine had its own home, configuration and volumes, so the launcher ran under its usual names. It was removed afterwards. No existing machine or volume was reset or deleted, and no unrelated container was removed.

## Results

Every row was run with real Podman.

| Check | Result | Machine |
| --- | --- | --- |
| Image build without cache | Passed in OCI format for linux/arm64, 104 MB. 11 Rust tests, 17 TypeScript tests and the DOM harness passed. Native and WASM targets compiled. | Test |
| Build on the owner's machine | After the change to 4 GiB, `./Start.command --build` took 24 seconds with some layers cached. The Rust, TypeScript and DOM harness tests ran and passed. Nothing ran out of memory, the key was replaced and the container is `healthy`. | Owner |
| Launch after a VM restart | The launcher started the stopped app again after the owner's VM restarted. | Owner |
| First launch | On the test machine the launcher built the image, waited for readiness and then called `open`, which was replaced by a recorder. On the owner's machine it was started with `open Start.command`, as Finder does, using an image loaded from the test machine. | Both |
| Browser opening | The default browser, Brave, connected to port 3847. Two more connections arrived than with `open` stubbed. | Owner |
| Health | The container reports `healthy`. The launcher also requires an authenticated response from `/api/current`. | Both |
| Network | Only `127.0.0.1:3847` listens. A request to the Mac's LAN address was refused. Requests with a wrong or missing key returned 401. | Test, listener on both |
| Permissions | UID 10001, read-only root, no effective or bounding capabilities, `no-new-privileges`, seccomp active. No home folder or Podman socket inside. | Test, settings on both |
| Limits | 1 GiB, two CPUs and 64 processes, read from the container's cgroup. | Test, settings on both |
| Storage | Only the `romy-dtf-data` volume is mounted, at `/data`. | Both |
| Persistence | Headless Chromium changed the width, saved, reloaded and exported a PNG through the native service. The edit survived a restart and a container replacement. | Test |
| Stop and restart | Stops in 0.2 seconds with exit 143. The launcher restarts the same container. | Both |
| Repeat launch | Reuses the running container without restarting it. | Both |
| Offline start | With every non-loopback connection denied to the launcher and the VM, the stopped VM and app started in 11 seconds. The project was restored and exported. | Test |
| Launch key | Absent from launcher output on the test machine, and from container logs, `podman inspect` and Podman events on the owner's. The file has mode 0600. | See result |

## Defects found and fixed

| Before | Now |
| --- | --- |
| Podman dropped the `HEALTHCHECK` instruction from the OCI image, so the container had no health check. | The launcher sets it when it creates the container. |
| The app ignored the stop signal. Every stop waited ten seconds and ended in a kill, exit 137. | An init process forwards the signal. |
| A wrong launch key was announced as a success and opened a session that could not sign in. | The launcher checks the key and explains how to replace it. |
| A build in a busy VM triggered the VM-wide out-of-memory killer, which can stop unrelated containers. | The launcher refuses to build with less than 1200 MiB available. |
| Any file placed in `engine`, `src` or `tests`, including a private project, entered the build. | Only the listed file types do. |
| Several failures showed only Podman's raw error or nothing. | Each names the problem and the next step. |

## Failure messages

| Situation | Evidence |
| --- | --- |
| Port 3847 in use, with a new or an existing container | Real |
| Wrong, malformed or missing launch key | Real |
| Stored project unreadable | Real |
| Container name used by another container | Real |
| Not enough VM memory | Real, on both machines |
| Build without internet | Real |
| No Podman machine | Real, with an empty Podman home |
| App does not answer, or is paused | Real |
| Podman not installed, rootful machine, browser fails to open | **Simulated** with stubbed commands |

The port, paused, no-answer, wrong-key and missing-key cases were repeated on the final launcher. The others, and the offline start, ran shortly before aafac5d. The later edits changed only the key message and how a failed container start is reported.

## Review fixes

Checked in e0e5752 on the owner's machine. The memory cases used **simulated** readings and a stubbed build. The curl case used the real app and key, with a test `.curlrc` and `open` stubbed.

| Case | Before | Now |
| --- | --- | --- |
| Memory cannot be read because SSH fails | Built anyway | Stops and explains |
| Available memory missing from the reading | Built anyway | Stops and explains |
| 869 or 1199 MiB available | Stopped, always suggesting 4096 MiB | Stops and suggests about 2 GiB more than the machine has |
| 1200 MiB available, and the machine's real reading | Not run | Proceeds to the build |
| A personal `.curlrc` with `verbose` or tracing | The launch key was written to the debug log | Nothing is written, because `-q` ignores that file |

The image and container were not rebuilt, since only the launcher changed.

## Memory

Full builds used between 860 and 1030 MiB at their peak, sampled five times per second. The DOM harness, which exports 3,000 × 3,429 px, needs about 850 MiB by itself. Node flags did not lower it. At 2 GiB the owner's VM had 811 to 873 MiB available, and the unchanged build failed there as #2 reported. At 4 GiB it had 2645 MiB available before the build and at least 1768 MiB during it. The running app used about 0.5 MiB when idle.

## Open items

- The launcher started a stopped VM only on the test machine. On the owner's machine the VM was started with `podman machine start`.
- The key is passed to `open` as an argument, so other processes on this Mac can read it for an instant.
- `/data` has mode 755 in the running container, although the Containerfile sets 700. Only the app's user can write to it.
- The base image tags can move. Pinning them is existing planned work.
- Export parity is covered by #5. Conflicts between tabs and recovery from a backup are covered by #6. Neither is claimed here.
- The combined checkpoint 7 review is in [the checkpoint record](../../CHECKPOINTS.md).
