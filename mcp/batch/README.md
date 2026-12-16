# Headless batch export

**Experimental.** Authorize a client to render one reviewed manifest without
opening the editor. The separate Podman container runs with networking disabled.
It has no access to the editor project volume. Only grant access to a client you
trust to create every output in the manifest.

## Prepare a manifest

1. From the repository root, run `./mcp/build.sh` followed by `./mcp/build-batch.sh`.
   [Live verification](../README.md#verification) also builds both images.
2. Create dedicated folders `~/RomyDTF-Batch/input` and `~/RomyDTF-Batch/output`.
   Keep only approved originals and `manifest.json` in the input folder. The output
   folder must support writes and hard links. Avoid symlinks. Never mount your home directory.
3. Run `shasum -a 256 ~/RomyDTF-Batch/input/mountain.svg` for this example.
   Replace the placeholder with the 64 lowercase hexadecimal digits. Review the
   physical width and processing settings before authorizing the batch.

```json
{
  "version": 1,
  "defaults": { "width": 280, "ppi": 300, "screen": true, "lpi": 35, "angle": 22 },
  "items": [
    {
      "file": "mountain.svg",
      "id": "mountain-black",
      "sha256": "REPLACE_WITH_FILE_SHA256",
      "settings": { "black": true, "fine": true }
    }
  ]
}
```

4. Run `shasum -a 256 ~/RomyDTF-Batch/input/manifest.json`. Set the absolute path
   of [batch.sh](../batch.sh) as the client's stdio command. Pass the manifest digest
   as its only argument. Changing the recipe or a source requires updated hashes
   and a newly authorized session.

## Run and inspect

All tools take zero arguments. `batch_inspect` checks the session. `batch_run`
reads and validates the manifest and starts work. Repeating the request in the same
session returns the current status. `batch_status` reports aggregate progress.
`batch_cancel` requests a stop at the next item or render boundary. Keep the
client open until the run ends.

## Limits and recovery

- Up to 20 items processed sequentially. The manifest is limited to 64 KiB.
  Use unique IDs of 1–48 lowercase ASCII letters, digits, hyphens or underscores,
  starting with a letter or digit. Use simple filenames without paths or spaces.
  Repeat a source with distinct IDs and settings to produce variants.
- Specify width in mm with up to three decimals. Item settings override individual
  defaults. Remaining values come from the [editor model](../../src/model.ts).
  Custom pattern images and external fonts are unsupported. Each output is
  limited to 40 million pixels, enough for a full 450 x 500 mm heat press at
  300 ppi in either orientation.
- SVG passes through the editor's filter. PNG must be non-interlaced RGB or RGBA8
  without scaling, profiles, orientation or custom gamma. The reader accepts only
  IHDR, IDAT, IEND, pHYs, sRGB, tEXt, iTXt and tIME chunks.
- Completed files appear as `id.png` and `report-UUID.json`. The report lists
  hashes, dimensions, pixels per metre, [warning indices](../../src/checks.ts)
  and individual errors. Existing files are never replaced. Inspect each output before printing.
- An interruption may leave a hidden `.part` file and no report. Keep completed
  PNGs, check them and authorize a fresh manifest for unfinished items.
  Sessions do not resume automatically.
