// The installable app's colors: the manifest and app.html cannot read CSS tokens, so they repeat the
// page background (`bg`, dark) from design-system/tokens.json. Run after a design-system sync:
//   node scripts/app-colors.mjs         writes them
//   node scripts/app-colors.mjs check   fails when they are out of step (src/lib/app-manifest.test.ts too)
import { readFileSync, writeFileSync } from 'node:fs';

const MANIFEST = 'static/manifest.webmanifest';
const APP_HTML = 'src/app.html';

const bg = JSON.parse(readFileSync('design-system/tokens.json', 'utf8')).color.tokens.find(
  (t) => t.name === 'bg'
).value.dark;

const manifestText = readFileSync(MANIFEST, 'utf8');
const manifest = JSON.parse(manifestText);
// Only the two values change, so the file keeps its formatting.
const wantedManifest = manifestText.replace(
  /"(background_color|theme_color)": "[^"]*"/g,
  (_, key) => `"${key}": "${bg}"`
);

const html = readFileSync(APP_HTML, 'utf8');
const wantedHtml = html.replace(
  /<meta name="theme-color" content="[^"]*" \/>/,
  `<meta name="theme-color" content="${bg}" />`
);

const stale = [
  manifest.background_color !== bg || manifest.theme_color !== bg ? MANIFEST : null,
  wantedHtml !== html ? APP_HTML : null
].filter(Boolean);

if (process.argv[2] === 'check') {
  if (stale.length) {
    console.error(
      `${stale.join(' and ')} not in step with the page background ${bg}: run node scripts/app-colors.mjs`
    );
    process.exit(1);
  }
} else {
  if (stale.includes(MANIFEST)) writeFileSync(MANIFEST, wantedManifest);
  if (stale.includes(APP_HTML)) writeFileSync(APP_HTML, wantedHtml);
  console.log(stale.length ? `Updated ${stale.join(' and ')} to ${bg}.` : `Already ${bg}.`);
}
