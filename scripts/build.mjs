import { build } from "esbuild";
import { readdir, copyFile } from "node:fs/promises";
import { join } from "node:path";
await build({
  entryPoints: ["src/client.js"],
  bundle: true,
  outfile: "public/app.js",
  format: "esm",
});
await build({
  entryPoints: ["src/checkers-ai.js"],
  bundle: true,
  outfile: "public/checkers-ai.js",
  format: "esm",
});
async function scan(p) {
  let out = [];
  for (const e of await readdir(p, { withFileTypes: true })) {
    let q = join(p, e.name);
    if (e.isDirectory()) out.push(...(await scan(q)));
    else out.push(q);
  }
  return out;
}
const files = await scan("node_modules/stockfish");
const js = files.find(
  (x) => /lite-single.*\.js$/.test(x) && !x.endsWith(".map"),
);
if (!js) throw Error("Stockfish lite single not found");
const stem = js.slice(0, -3);
await copyFile(js, "public/stockfish.js");
const wasm = files.filter((x) => x.startsWith(stem) && x.endsWith(".wasm"));
if (!wasm.length) throw Error("Stockfish WASM not found");
for (const f of wasm)
  await copyFile(f, "public/stockfish" + f.slice(stem.length));
