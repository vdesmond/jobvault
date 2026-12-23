// Copy the built plugin into a vault: JOBVAULT_VAULT=/path/to/vault npm run deploy
import { copyFileSync, mkdirSync } from "fs";
import { join } from "path";

const vault = process.env.JOBVAULT_VAULT;
if (!vault) {
  console.error("Set JOBVAULT_VAULT to the vault folder, e.g. JOBVAULT_VAULT=~/notes npm run deploy");
  process.exit(1);
}
const dir = join(vault, ".obsidian", "plugins", "jobvault");
mkdirSync(dir, { recursive: true });
for (const f of ["main.js", "manifest.json", "styles.css"]) copyFileSync(f, join(dir, f));
console.log(`Copied to ${dir}. Reload the plugin in Obsidian (Settings → Community plugins).`);
