import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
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
const font = await readFile('node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2');
const styles = (await read('src/styles.css')).replace('/* FONT */', `@font-face{font-family:Manrope;src:url(data:font/woff2;base64,${font.toString('base64')}) format('woff2');font-display:swap;font-weight:200 800}`);
const supportedZones = [...new Set([...Intl.supportedValuesOf('timeZone'), 'Asia/Kolkata', 'Asia/Calcutta', 'UTC'])];
const domain = (await read('src/Domain.js')).replace(/\/\* IANA_ZONES \*\/ \[[^\]]+\]/, JSON.stringify(supportedZones));
const licenses = await Promise.all([
  ['Chart.js', 'chart.js/LICENSE.md'],
  ['Lucide', 'lucide/LICENSE'],
  ['Manrope', '@fontsource-variable/manrope/LICENSE'],
  ['Simple Icons', 'simple-icons/LICENSE.md']
].map(async ([name, path]) => name + '\n' + await read('node_modules/' + path)));
const parts = {
  STYLES: styles,
  CHART: await read('node_modules/chart.js/dist/chart.umd.js'),
  LUCIDE: await read('node_modules/lucide/dist/umd/lucide.min.js'),
  DOMAIN: domain,
  CATALOG: 'const CATALOG = ' + JSON.stringify(manifest) + ';',
  CLIENT: await read('src/client.js')
};
const notice = '\n<!-- Bundled third-party license notices\n' + licenses.join('\n\n').replace(/--/g, '—') + '\n-->\n';
const entry = (await read('src/index.html')).replace('</head>', notice + '</head>').replace(/\/\* (\w+) \*\//g, (_, key) => parts[key].replace(/<\/script/gi, '<\\/script'));
await mkdir('dist/gas', { recursive: true });
await mkdir('dist/demo', { recursive: true });
await Promise.all([
  writeFile('dist/gas/Index.html', entry),
  writeFile('dist/demo/index.html', entry),
  writeFile('dist/gas/Domain.gs', domain),
  copyFile('src/Server.gs', 'dist/gas/Server.gs'),
  copyFile('src/appsscript.json', 'dist/gas/appsscript.json')
]);
