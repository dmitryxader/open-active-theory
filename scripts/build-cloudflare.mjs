import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) throw new Error(command + " " + args.join(" ") + " завершился с кодом " + result.status);
}

const root = process.cwd();
run("npm", ["run", "build"]);
run("npx", ["cf", "build"]);

const source = path.join(root, "public");
const destination = path.join(root, ".cloudflare", "output", "v1", "assets");
await fs.mkdir(destination, { recursive: true });
await fs.rm(path.join(destination, "assets", "geometry", "tree_room", "tree.json"), { force: true });

const excluded = new Set(["assets/geometry/tree_room/tree.json"]);
const copied = [];
async function copyTree(from, relative = "") {
  const entries = await fs.readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    const rel = path.posix.join(relative, entry.name);
    const abs = path.join(from, entry.name);
    if (entry.isDirectory()) {
      await fs.mkdir(path.join(destination, rel), { recursive: true });
      await copyTree(abs, rel);
      continue;
    }
    if (!entry.isFile() || excluded.has(rel)) continue;
    const stat = await fs.stat(abs);
    if (stat.size > 25 * 1024 * 1024) {
      throw new Error("Cloudflare Static Assets: файл превышает 25 MiB: " + rel + " (" + stat.size + " байт)");
    }
    await fs.copyFile(abs, path.join(destination, rel));
    copied.push({ path: rel, size: stat.size });
  }
}
await copyTree(source);

for (const name of ["uil.1780406240914.json", "uil.json"]) {
  const file = path.join(source, "assets", "data", name);
  try {
    const value = JSON.parse(await fs.readFile(file, "utf8"));
    if (JSON.stringify(value).includes("tree_room/tree.json")) {
      throw new Error("Нельзя исключать tree.json: активная UIL-конфигурация на него ссылается");
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
await fs.access(path.join(destination, "assets", "geometry", "tree_room", "tree.bin"));
if (copied.length > 20000) throw new Error("Cloudflare Static Assets: превышен лимит 20 000 файлов");
console.log("Cloudflare asset bundle:", copied.length, "файлов;", copied.reduce((n, item) => n + item.size, 0), "байт");
console.log("Исключён только неиспользуемый UIL tree_room/tree.json (33,3 MB); активная сцена использует tree_room/tree.bin.");
