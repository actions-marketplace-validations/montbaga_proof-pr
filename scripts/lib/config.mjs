import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CONFIG_FILE = '.proof-pr.json';

/**
 * The project's own settings, all optional:
 * { "test": "npm test", "setup": "npm ci", "link": ["node_modules"],
 *   "shots": [{ "page": "index.html", "root": "site", "phone": true }],
 *   "oneWay": [...], "wide": [...], "ignore": [...] }
 */
export function loadConfig(root) {
  const file = join(root, CONFIG_FILE);
  if (!existsSync(file)) return { found: false };
  try {
    return { found: true, ...JSON.parse(readFileSync(file, 'utf8')) };
  } catch (e) {
    throw new Error(`${CONFIG_FILE} is not valid JSON: ${e.message}`);
  }
}
