// Prints the SQL that fills an empty database with the captions in src/captions.csv.
import { readFileSync } from "node:fs";
import { parseCsv } from "../src/captions.js";

const FIELDS = ["id", "caption", "type", "article", "article_link", "image_link", "image_source_page"];
const quote = (s) => `'${s.replaceAll("'", "''")}'`;
const rows = parseCsv(readFileSync(new URL("../src/captions.csv", import.meta.url), "utf8"))
  .map((c) => `(${FIELDS.map((f) => quote(c[f])).join(",")})`);

for (let i = 0; i < rows.length; i += 100) {
  console.log(`INSERT OR IGNORE INTO captions (${FIELDS}) VALUES\n${rows.slice(i, i + 100).join(",\n")};`);
}
