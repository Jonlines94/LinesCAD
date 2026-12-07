// Bundles the renderer and the geometry worker into app/, and copies the runtime files the
// worker fetches (OpenCascade wasm, font) plus the licence texts shown in the About screen.
import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const r = (...p) => path.join(root, ...p);
const watch = process.argv.includes('--watch');
const dev = watch || process.argv.includes('--dev');

const pkg = JSON.parse(fs.readFileSync(r('package.json'), 'utf8'));
const common = {
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  bundle: true,
  platform: 'browser',
  target: 'chrome130',
  sourcemap: dev ? 'linked' : false,
  minify: !dev,
  logLevel: 'info',
  legalComments: 'none',
};

const builds = [
  { ...common, entryPoints: [r('src/ui/main.js')], outfile: r('app/renderer.js'), format: 'iife' },
  // The OpenCascade loader uses import.meta.url and a Node-only dynamic import, so the
  // worker is an ES module worker and node:* stays external (never reached in a browser).
  { ...common, entryPoints: [r('src/worker.js')], outfile: r('app/worker.js'), format: 'esm', external: ['node:*'] },
  // AI assistant, main process only (Electron's Node): the Anthropic SDK bundled in, no node_modules shipped
  { ...common, platform: 'node', target: 'node20', format: 'cjs', entryPoints: [r('src/main/ai.js')], outfile: r('app/ai-main.cjs'), sourcemap: false },
];

fs.mkdirSync(r('app/licenses'), { recursive: true });
const copies = [
  ['node_modules/replicad-opencascadejs/dist/replicad_single.wasm', 'app/replicad_single.wasm'],
  ['assets/DejaVuSans-Bold.ttf', 'app/DejaVuSans-Bold.ttf'],
  ['node_modules/replicad-opencascadejs/LICENSE', 'app/licenses/opencascade-LGPL-2.1.txt'],
  ['node_modules/replicad/LICENSE', 'app/licenses/replicad-MIT.txt'],
  ['node_modules/three/LICENSE', 'app/licenses/three-MIT.txt'],
  ['assets/DejaVu-LICENSE.txt', 'app/licenses/dejavu.txt'],
  ['node_modules/electron/dist/LICENSE', 'app/licenses/electron-MIT.txt'],
];
for (const [from, to] of copies) {
  const src = r(from), dst = r(to);
  if (!fs.existsSync(src)) { console.warn('missing', from); continue; }
  const s = fs.statSync(src);
  if (!fs.existsSync(dst) || fs.statSync(dst).size !== s.size) fs.copyFileSync(src, dst);
}

if (watch) {
  for (const b of builds) await (await esbuild.context(b)).watch();
  console.log('watching…');
} else {
  await Promise.all(builds.map((b) => esbuild.build(b)));
}
