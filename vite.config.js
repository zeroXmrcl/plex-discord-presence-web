import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { INSTALL_BASE_URL, SOURCE_URL } from './site.config.js';

const INSTALLERS = ['install.sh', 'install.ps1'];
const PLACEHOLDER = /__INSTALL_BASE_URL__/g;

// Read an installer and fill in the host. Installers must stay pure ASCII:
// Windows PowerShell 5.1 decodes "irm" responses without a charset as Latin-1.
function renderInstaller(name) {
  const file = fileURLToPath(new URL(`./installers/${name}`, import.meta.url));
  const text = readFileSync(file, 'utf8').replace(PLACEHOLDER, INSTALL_BASE_URL);
  const bad = text.search(/[^\x09\x0a\x0d\x20-\x7e]/);
  if (bad !== -1) throw new Error(`${name}: non-ASCII character at offset ${bad}`);
  if (text.includes('\r')) throw new Error(`${name}: must use LF line endings`);
  return text;
}

// Serves the installers in dev and writes them (plus SHA256SUMS) into dist/.
function installers() {
  return {
    name: 'installers',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url || '').split('?')[0].slice(1);
        if (!INSTALLERS.includes(name)) return next();
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(renderInstaller(name));
      });
    },
    generateBundle() {
      const sums = [];
      for (const name of INSTALLERS) {
        const source = renderInstaller(name);
        this.emitFile({ type: 'asset', fileName: name, source });
        sums.push(`${createHash('sha256').update(source).digest('hex')}  ${name}`);
      }
      this.emitFile({ type: 'asset', fileName: 'SHA256SUMS', source: `${sums.join('\n')}\n` });
    },
  };
}

// A strict Content-Security-Policy for the built page: everything from this
// origin only, so neither the page nor the bundled shader library can reach
// any other host. Not used in dev, where Vite needs inline scripts.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'none'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function csp() {
  return {
    name: 'csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<!--csp-->', `<meta http-equiv="Content-Security-Policy" content="${CSP}">`);
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __INSTALL_BASE_URL__: JSON.stringify(INSTALL_BASE_URL),
  },
  plugins: [
    {
      name: 'site-config-html',
      transformIndexHtml: (html) => html
        .replaceAll('%SOURCE_URL%', SOURCE_URL)
        .replaceAll('%INSTALL_BASE_URL%', INSTALL_BASE_URL),
    },
    installers(),
    csp(),
  ],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
  },
});
