import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const githubPages404Plugin = (isDocsBuild: boolean, hasRepoBase: boolean) => ({
  name: 'github-pages-spa-404',
  closeBundle() {
    if (!isDocsBuild) return;
    const docsDir = path.resolve(__dirname, 'docs');
    const indexPath = path.join(docsDir, 'index.html');
    const notFoundPath = path.join(docsDir, '404.html');
    if (!fs.existsSync(indexPath)) return;

    if (hasRepoBase) {
      // With absolute /<repo>/ asset URLs, copying index.html lets /<repo>/live/PIN load directly.
      fs.copyFileSync(indexPath, notFoundPath);
      return;
    }

    // For local/branch builds using relative './' assets, redirect back to app root with ?__route=
    // so JS/CSS bundles resolve cleanly before restoring any LMS route path.
    const redirectHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>All Ears</title>
    <script>
      (function () {
        var loc = window.location;
        var path = loc.pathname || '/';
        var match = path.match(/^(\\/.*?)?\\/(live|listening|classroom|admin|vocabulary|grammar|reading|speaking|writing)(\\/|$)/i);
        var base = '/';
        var route = path;
        if (match) {
          base = (match[1] || '') + '/';
          route = path.slice((match[1] || '').length) || '/';
        } else {
          var parts = path.split('/').filter(Boolean);
          if (parts.length > 0 && /\\.github\\.io$/i.test(loc.hostname)) {
            base = '/' + parts[0] + '/';
            route = '/' + parts.slice(1).join('/');
          } else {
            base = '/';
            route = path;
          }
        }
        var search = loc.search ? '&' + loc.search.slice(1) : '';
        loc.replace(loc.origin + base + '?__route=' + encodeURIComponent(route) + search + (loc.hash || ''));
      })();
    </script>
  </head>
  <body></body>
</html>
`;
    fs.writeFileSync(notFoundPath, redirectHtml, 'utf-8');
  },
});

export default defineConfig(() => {
  const outDirIdx = process.argv.indexOf('--outDir');
  const outDirArg = outDirIdx >= 0 ? process.argv[outDirIdx + 1] : '';
  const isDocsBuild =
    outDirArg === 'docs' || process.argv.includes('--outDir=docs');

  const repoName = process.env.GITHUB_REPOSITORY
    ? `/${process.env.GITHUB_REPOSITORY.split('/')[1]}/`
    : '';
  const explicitBase = process.env.BASE_URL || process.env.BASE_PATH || '';
  // Render/Node server build (dist/) MUST use '/' so nested routes like /live/123456 load assets cleanly.
  const base = explicitBase || repoName || (isDocsBuild ? './' : '/');

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      githubPages404Plugin(isDocsBuild, Boolean(explicitBase || repoName)),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
