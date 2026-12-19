import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Relative base: the build works from any subpath, e.g. GitHub Pages' /<repo>/.
const PUBLIC_FILES = ['manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'];

// Emits third-party-licenses.txt with the license text of every runtime dependency, which the
// minified bundle no longer carries. Runs before flunky-sw so the file is precached.
function licenses() {
  return {
    name: 'flunky-licenses',
    apply: 'build',
    generateBundle() {
      const deps = Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).dependencies);
      const source = deps.map((name) => {
        const pkg = JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8'));
        const text = readFileSync(`node_modules/${name}/LICENSE`, 'utf8').trim();
        return `${name} ${pkg.version} (${pkg.license})\n${'='.repeat(60)}\n\n${text}\n`;
      }).join('\n\n');
      this.emitFile({ type: 'asset', fileName: 'third-party-licenses.txt', source: `This game bundles the following software.\n\n${source}` });
    },
  };
}

// Emits sw.js with the exact file list of this build, so the game works offline after one visit.
function serviceWorker() {
  return {
    name: 'flunky-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = ['./', ...Object.keys(bundle).map((f) => `./${f}`), ...PUBLIC_FILES.map((f) => `./${f}`)];
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync('sw.template.js', 'utf8')
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify(files));
      new Function(source); // a service worker that fails to parse never installs, silently: fail the build instead
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 3000 },
  plugins: [licenses(), serviceWorker()],
  test: { exclude: ['**/node_modules/**', '.claude/**', 'prototypes/**'] },
});
