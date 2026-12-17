import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { swatches } from './scripts/swatches'

const notices = [
  'LICENSE',
  'THIRD_PARTY.md',
  'node_modules/svelte/LICENSE.md',
  'node_modules/@lucide/svelte/LICENSE',
  'node_modules/fflate/LICENSE',
  'node_modules/@fontsource-variable/inter/LICENSE',
]
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n\n')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
export default defineConfig(async () => ({
  define: { __FINISH_SWATCHES__: JSON.stringify(await swatches()) },
  plugins: [
    svelte(),
    {
      name: 'include-licenses',
      transformIndexHtml(html: string) {
        return html.replace(
          '</body>',
          '<template id="third-party-notices"><pre>' + notices + '</pre></template></body>',
        )
      },
    },
    viteSingleFile(),
  ],
  build: { target: 'es2022', assetsInlineLimit: 16000000 },
  // Classic inline workers can run from a file URL with an opaque origin in Chromium.
  worker: { format: 'iife' as const },
}))
