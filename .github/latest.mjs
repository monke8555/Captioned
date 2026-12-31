// Writes files/latest.json, where the apps look for a newer version.
// node .github/latest.mjs <version> <url the files are downloaded from>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const [version, base] = process.argv.slice(2);
const files = readdirSync("files");
const platforms = {};
for (const [ending, names] of Object.entries({
  "-setup.exe": ["windows-x86_64"],
  ".app.tar.gz": ["darwin-aarch64", "darwin-x86_64"],
  ".AppImage": ["linux-x86_64"],
})) {
  const file = files.find((f) => f.endsWith(ending));
  if (!file) { console.warn(`No ${ending}`); continue; }
  const signature = readFileSync(`files/${file}.sig`, "utf8");
  for (const name of names) platforms[name] = { url: `${base}/${file}`, signature };
}
writeFileSync("files/latest.json", JSON.stringify({ version, platforms }, null, 2));
