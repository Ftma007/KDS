import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import crypto from 'crypto';
import fs from 'fs';

/**
 * Writes update/manifest.json into the build: every file with its SHA-256 and size, when it
 * was built and which server it talks to. The Android app reads this from the live site to
 * fetch newer screens without a new APK, and only takes a build made for its own server.
 * Adds one file to the build; nothing else changes.
 */
function updateManifest(): Plugin {
  let outDir = '';
  let apiUrl = '';
  let building = false;
  return {
    name: 'kds-update-manifest',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
      apiUrl = String(config.env.VITE_API_URL || '');
      building = config.command === 'build';
    },
    closeBundle() {
      if (!building || !fs.existsSync(outDir)) return;
      const files: { path: string; sha256: string; size: number }[] = [];
      const walk = (dir: string) => {
        for (const name of fs.readdirSync(dir).sort()) {
          const full = path.join(dir, name);
          const rel = path.relative(outDir, full).split(path.sep).join('/');
          if (fs.statSync(full).isDirectory()) walk(full);
          else if (rel !== 'update/manifest.json') {
            const data = fs.readFileSync(full);
            files.push({ path: rel, sha256: crypto.createHash('sha256').update(data).digest('hex'), size: data.length });
          }
        }
      };
      walk(outDir);
      const id = crypto.createHash('sha256').update(apiUrl + '\n' + files.map(f => f.path + ':' + f.sha256).join('\n')).digest('hex').slice(0, 32);
      fs.mkdirSync(path.join(outDir, 'update'), { recursive: true });
      fs.writeFileSync(path.join(outDir, 'update', 'manifest.json'), JSON.stringify({ format: 1, id, builtAt: Date.now(), apiUrl, files }, null, 1));
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), updateManifest()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
