import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import * as brand from 'simple-icons';

const read = path => readFile(path, 'utf8');
const manifest = [
  ['Netflix','netflix.com','Entertainment','siNetflix','#fff0f1'],
  ['Spotify','spotify.com','Entertainment','siSpotify','#e8faf0'],
  ['Google One','one.google.com','Productivity','siGoogledrive','#eaf1ff'],
  ['Notion','notion.so','Productivity','siNotion','#f0eff4'],
  ['YouTube Premium','youtube.com','Entertainment','siYoutube','#fff0f1'],
  ['iCloud+','icloud.com','Utilities','siIcloud','#e9f5ff'],
  ['Figma','figma.com','Productivity','siFigma','#f6eaff'],
  ['Canva','canva.com','Productivity','siCanva','#e4faff'],
  ['Adobe Creative Cloud','adobe.com','Productivity','siAdobecreativecloud','#fff0f1'],
  ['GitHub','github.com','Productivity','siGithub','#f0eff4'],
  ['Apple Music','music.apple.com','Entertainment','siApplemusic','#fff0f3'],
  ['ChatGPT Plus','chatgpt.com','Productivity','siOpenai','#e6f8f1']
].map(([name, domain, category, symbol, background]) => {
  const { path, hex } = brand[symbol];
  return { name, domain, category, path, color: '#' + (hex === 'FFFFFF' ? '202338' : hex), background };
});
const operatorIcons = {
  airtel: brand.siAirtel.svg.replace('<svg ', '<svg fill="#' + brand.siAirtel.hex + '" '),
  jio: await read('src/operator-icons/jio.svg'),
  vi: await read('src/operator-icons/vi.svg')
};
for (const [operator, svg] of Object.entries(operatorIcons)) {
  operatorIcons[operator] = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}
const [font, currencyFont] = await Promise.all(['latin','latin-ext'].map(subset =>
  readFile('node_modules/@fontsource-variable/geist/files/geist-' + subset + '-wght-normal.woff2')));
const sourceStyles = await read('src/styles.css');
const fontFace = (file, range = '') => `@font-face{font-family:Geist;src:url(data:font/woff2;base64,${file.toString('base64')}) format('woff2');font-display:swap;font-weight:100 900${range}}`;
const styles = sourceStyles.replace('/* FONT */', fontFace(font) + fontFace(currencyFont,';unicode-range:U+20B9'));
const supportedZones = [...new Set([...Intl.supportedValuesOf('timeZone'), 'Asia/Kolkata', 'Asia/Calcutta', 'UTC'])];
const domain = (await read('src/Domain.js')).replace(/\/\* IANA_ZONES \*\/ \[[^\]]+\]/, JSON.stringify(supportedZones));
const licenses = await Promise.all([
  ['Chart.js', 'chart.js/LICENSE.md'],
  ['Lucide', 'lucide/LICENSE'],
  ['Geist', '@fontsource-variable/geist/LICENSE'],
  ['Simple Icons', 'simple-icons/LICENSE.md']
].map(async ([name, path]) => name + '\n' + await read('node_modules/' + path)));
const parts = {
  STYLES: styles,
  CHART: await read('node_modules/chart.js/dist/chart.umd.js'),
  LUCIDE: await read('node_modules/lucide/dist/umd/lucide.min.js'),
  DOMAIN: domain,
  CATALOG: 'const CATALOG = ' + JSON.stringify(manifest) + ';\nconst OPERATOR_ICONS = ' + JSON.stringify(operatorIcons) + ';',
  CLIENT: await read('src/client.js')
};
const notice = '\n<!-- Bundled third-party license notices\n' + licenses.join('\n\n').replace(/--/g, '—') + '\n-->\n';
const template = await read('src/index.html');
const renderEntry = values => template.replace('</head>', notice + '</head>')
  .replace(/\/\* (\w+) \*\//g, (_, key) => values[key].replace(/<\/script/gi, '<\\/script'));
const entry = renderEntry(parts);
// A small, pasteable alternative for the initial Apps Script install on iOS.
const library = (name, path, source) => {
  const integrity = 'sha384-' + createHash('sha384').update(source).digest('base64');
  return `<script src="https://cdn.jsdelivr.net/npm/${name}@${path}" integrity="${integrity}" crossorigin="anonymous"></script>`;
};
const { dependencies } = JSON.parse(await read('package.json'));
const payload = gzipSync(JSON.stringify({
  styles: sourceStyles.replace('/* FONT */', ''),
  scripts: [parts.DOMAIN, parts.CATALOG, parts.CLIENT]
}), { level: 9 }).toString('base64');
const compactEntry = template
  .replace('<style>/* STYLES */</style>', '<style id="subledger-style"></style>')
  .replace('<script>/* CHART */</script>', library('chart.js', dependencies['chart.js'] + '/dist/chart.umd.js', parts.CHART))
  .replace('<script>/* LUCIDE */</script>', library('lucide', dependencies.lucide + '/dist/umd/lucide.min.js', parts.LUCIDE))
  .replace(/  <script>\/\* (DOMAIN|CATALOG|CLIENT) \*\/<\/script>\n/g, '')
  .replace('</head>', '<!-- Catalog artwork from Simple Icons, CC0 1.0. -->\n</head>')
  .replace('</body>', () => `  <script>
    (async () => {
      try {
        if (!window.Chart || !window.lucide) throw new Error('The chart or icon library could not load. Check your connection and reload.');
        if (typeof DecompressionStream !== 'function') throw new Error('This compact installer requires Safari 16.4 or later. Use the full Index.html for older browsers.');
        const packed = [\n${payload.match(/.{1,120}/g).map(line => '          ' + JSON.stringify(line)).join(',\n')}\n        ].join('');
        const bytes = Uint8Array.from(atob(packed), char => char.charCodeAt(0));
        const decoded = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
        document.getElementById('subledger-style').textContent = decoded.styles;
        for (const source of decoded.scripts) {
          const script = document.createElement('script');
          script.textContent = source;
          document.body.appendChild(script);
        }
      } catch (error) {
        const message = document.querySelector('#main .loading');
        if (message) message.textContent = error.message;
      }
    })();
  </script>
</body>`);

const appManifest = await read('src/pwa/manifest.webmanifest');
const offlineScript = await read('src/pwa/sw.js');
const localScripts = await Promise.all(['LocalStore.js','CalendarExport.js'].map(file => read('src/pwa/' + file)));
const iconNames = [180,192,512].map(size => 'icon-' + size + '.png');
const icons = await Promise.all(iconNames.map(file => readFile('src/pwa/' + file)));
const localEntry = renderEntry({ ...parts, CLIENT: [...localScripts, parts.CLIENT].join('\n') })
  .replace('<title>SubLedger</title>', `<title>SubLedger</title>
  <meta name="subledger-local" content="true">
  <meta name="theme-color" content="${JSON.parse(appManifest).theme_color}">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="apple-touch-icon" href="icon-180.png">`)
  .replace('</body>', `  <script>
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(error => console.warn('Offline setup failed', error));
    }
  </script>
</body>`);
const version = createHash('sha256').update(localEntry).update(appManifest).update(offlineScript);
for (const icon of icons) version.update(icon);
const worker = offlineScript.replace('BUILD_VERSION', version.digest('hex').slice(0,16));

await mkdir('dist/gas', { recursive: true });
await mkdir('dist/demo', { recursive: true });
await mkdir('dist/iphone', { recursive: true });
await mkdir('dist/pwa', { recursive: true });
await Promise.all([
  writeFile('dist/gas/Index.html', entry),
  writeFile('dist/iphone/Index.html.txt', compactEntry),
  writeFile('dist/demo/index.html', entry),
  writeFile('dist/pwa/index.html', localEntry),
  writeFile('dist/pwa/sw.js', worker),
  writeFile('dist/pwa/manifest.webmanifest', appManifest),
  ...icons.map((icon, index) => writeFile('dist/pwa/' + iconNames[index], icon)),
  writeFile('dist/gas/Domain.gs', domain),
  copyFile('src/Server.gs', 'dist/gas/Server.gs'),
  copyFile('src/appsscript.json', 'dist/gas/appsscript.json')
]);
