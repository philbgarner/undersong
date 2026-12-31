import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

/** `CHROME_PATH`, or an installed Chromium or Chrome. */
export function findBrowser() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), '.cache/ms-playwright');
  const installed = (existsSync(cache) ? readdirSync(cache) : [])
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
    .map((name) => join(cache, name, 'chrome-linux64/chrome'));
  const onPath = onPathAs(['google-chrome', 'chromium', 'chromium-browser']);
  return [...installed, ...onPath].find((path) => existsSync(path));
}

/** `FIREFOX_PATH`, or an installed Firefox. */
export const findFirefox = () => process.env.FIREFOX_PATH || onPathAs(['firefox', 'firefox-esr']).find((path) => existsSync(path));

/** Every place where programs of these names can be. */
function onPathAs(names) {
  const folders = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  return names.flatMap((name) => folders.map((folder) => join(folder, name)));
}
