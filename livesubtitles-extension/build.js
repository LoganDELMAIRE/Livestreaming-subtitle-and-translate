import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync, cpSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, 'dist');
const SRC = resolve(__dirname, 'src');
const PUB = resolve(__dirname, 'public');

const watch = process.argv.includes('--watch');

const shared = {
  bundle: true,
  format: /** @type {'iife'} */ ('iife'),
  target: 'chrome120',
  platform: 'browser',
  sourcemap: watch ? 'inline' : false,
  minify: !watch,
  treeShaking: true,
};

const entries = [
  { in: `${SRC}/background/background.ts`,  out: `${OUT}/background` },
  { in: `${SRC}/offscreen/offscreen.ts`,   out: `${OUT}/offscreen` },
  { in: `${SRC}/content/content.ts`,       out: `${OUT}/content` },
  { in: `${SRC}/popup/popup.ts`,           out: `${OUT}/popup` },
];

async function build() {
  mkdirSync(`${OUT}/icons`, { recursive: true });

  // Compiler chaque entry séparément (MV3 : pas d'ES modules dans les scripts)
  await Promise.all(
    entries.map(({ in: entryIn, out: entryOut }) =>
      esbuild.build({
        ...shared,
        entryPoints: [entryIn],
        outfile: entryOut + '.js',
      })
    )
  );

  // CSS content script
  await esbuild.build({
    entryPoints: [`${SRC}/content/subtitle.css`],
    bundle: true,
    outfile: `${OUT}/subtitle.css`,
    minify: !watch,
  });

  // CSS + HTML du popup
  await esbuild.build({
    entryPoints: [`${SRC}/popup/popup.css`],
    bundle: true,
    outfile: `${OUT}/popup.css`,
    minify: !watch,
  });

  // Fichiers statiques
  copyFileSync(`${SRC}/offscreen/offscreen.html`, `${OUT}/offscreen.html`);
  copyFileSync(`${SRC}/popup/popup.html`,         `${OUT}/popup.html`);
  copyFileSync(`${PUB}/manifest.json`,            `${OUT}/manifest.json`);

  // Icônes
  if (existsSync(`${PUB}/icons`)) {
    cpSync(`${PUB}/icons`, `${OUT}/icons`, { recursive: true });
  }

  console.log(`✅ Build terminé → dist/`);
}

if (watch) {
  const ctx = await esbuild.context({
    ...shared,
    entryPoints: entries.map((e) => e.in),
    outdir: OUT,
    plugins: [
      {
        name: 'on-rebuild',
        setup(build) {
          build.onEnd((result) => {
            if (result.errors.length === 0) console.log('🔄 Rebuild OK');
            else console.error('❌ Rebuild errors:', result.errors);
          });
        },
      },
    ],
  });
  await ctx.watch();
  console.log('👀 Watch mode actif...');
} else {
  await build();
}
