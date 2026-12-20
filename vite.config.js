import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Relative base: the build works from any subpath, e.g. GitHub Pages' /<repo>/.
const PUBLIC_FILES = ['manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'];

// Emits sw.js with the exact file list of this build, so the game works offline after one visit.
function serviceWorker() {
  return {
    name: 'flunky-sw',
    apply: 'build',
    // order: 'post' runs this after Vite's own generateBundle hooks, so the license file it emits is in `bundle`.
    generateBundle: { order: 'post', handler(_, bundle) {
      const files = ['./', ...Object.keys(bundle).map((f) => `./${f}`), ...PUBLIC_FILES.map((f) => `./${f}`)];
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync('sw.template.js', 'utf8')
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify(files));
      new Function(source); // a service worker that fails to parse never installs, silently: fail the build instead
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    } },
  };
}

export default defineConfig({
  base: './',
  // Minifying strips the dependencies' license notices: ship them as a separate file instead.
  build: { target: 'es2022', chunkSizeWarningLimit: 3000, license: { fileName: 'third-party-licenses.md' } },
  plugins: [serviceWorker()],
  test: { exclude: ['**/node_modules/**', '.claude/**', 'prototypes/**'] },
});
