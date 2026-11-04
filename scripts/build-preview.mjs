import { spawn } from "node:child_process";
import { cp, lstat, mkdir, readFile, readdir, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workspace = await realpath(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
const staging = path.join(workspace, ".preview-build");
const output = path.join(workspace, "out");
const allowedRemovals = new Set([
  path.join(staging, "out"),
  path.join(staging, ".next"),
  path.join(staging, "src"),
  path.join(staging, "public"),
  output,
]);

function assertInsideWorkspace(candidate) {
  const relative = path.relative(workspace, path.resolve(candidate));
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error("Refusing a filesystem operation outside the preview workspace.");
  }
}

async function exists(candidate) {
  try { await lstat(candidate); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}

async function assertResolvedInside(candidate) {
  assertInsideWorkspace(candidate);
  if (await exists(candidate)) assertInsideWorkspace(await realpath(candidate));
}

async function removeBuildOutput(candidate) {
  if (!allowedRemovals.has(path.resolve(candidate))) throw new Error("Refusing to remove an unexpected build directory.");
  await assertResolvedInside(candidate);
  await rm(candidate, { recursive: true, force: true });
}

async function copySource(source, destination, skipApi = false) {
  await assertResolvedInside(destination);
  await cp(source, destination, {
    recursive: true,
    force: true,
    filter: async (entry) => {
      const relative = path.relative(source, entry);
      if (path.basename(entry).startsWith(".env")) return false;
      if (skipApi && (relative === path.join("app", "api") || relative.startsWith(`app${path.sep}api${path.sep}`))) return false;
      if ((await lstat(entry)).isSymbolicLink()) throw new Error("Preview source must not contain symbolic links.");
      return true;
    },
  });
}

await assertResolvedInside(staging);
await mkdir(staging, { recursive: true });
for (const entry of await readdir(staging)) {
  if (entry.startsWith(".env")) throw new Error("Remove environment files from .preview-build before exporting a static preview.");
}
await removeBuildOutput(path.join(staging, "out"));
await removeBuildOutput(path.join(staging, ".next"));
await removeBuildOutput(path.join(staging, "src"));
await removeBuildOutput(path.join(staging, "public"));
await copySource(path.join(workspace, "src"), path.join(staging, "src"), true);
if (await exists(path.join(staging, "src", "app", "api"))) {
  throw new Error("Unexpected API routes exist in the preview staging directory. The static preview must not include a token server.");
}
await copySource(path.join(workspace, "public"), path.join(staging, "public"));
for (const filename of ["package.json", "postcss.config.mjs", "next-env.d.ts"]) {
  await cp(path.join(workspace, filename), path.join(staging, filename), { force: true });
}

const tsconfig = JSON.parse(await readFile(path.join(workspace, "tsconfig.json"), "utf8"));
tsconfig.compilerOptions = { ...tsconfig.compilerOptions, incremental: false };
tsconfig.include = ["next-env.d.ts", "src/**/*.ts", "src/**/*.tsx", ".next/types/**/*.ts"];
tsconfig.exclude = ["node_modules", "out"];
await writeFile(path.join(staging, "tsconfig.json"), JSON.stringify(tsconfig, null, 2) + "\n");
await writeFile(path.join(staging, "next.config.mjs"), `import path from "node:path";
import { fileURLToPath } from "node:url";
export default {
  output: "export",
  trailingSlash: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)),
};
`);

const rootModules = await realpath(path.join(workspace, "node_modules"));
const stagedModules = path.join(staging, "node_modules");
if (await exists(stagedModules)) {
  if (!(await lstat(stagedModules)).isSymbolicLink() || await realpath(stagedModules) !== rootModules) {
    throw new Error("Preview node_modules must be a link to this project's existing dependencies.");
  }
} else {
  await symlink(rootModules, stagedModules, process.platform === "win32" ? "junction" : "dir");
}

const buildEnv = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: "",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  NEXT_TELEMETRY_DISABLED: "1",
};
for (const key of ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"]) delete buildEnv[key];

try {
  console.log("Building the isolated static preview (live services disabled)…");
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(rootModules, "next", "dist", "bin", "next"), "build", "--webpack"], {
      cwd: staging, env: buildEnv, stdio: "inherit", shell: false, windowsHide: true,
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Static preview build failed (${signal || code}).`));
    });
  });
  const stagedOutput = path.join(staging, "out");
  await assertResolvedInside(stagedOutput);
  if (!(await exists(path.join(stagedOutput, "index.html")))) throw new Error("The static build did not produce an index page.");
  await removeBuildOutput(output);
  await cp(stagedOutput, output, { recursive: true });
  console.log("Static preview is ready in out/. The full Next.js source and server routes are unchanged.");
} finally {
  // Remove only the temporary link; never recursively touch root node_modules.
  if (await exists(stagedModules) && (await lstat(stagedModules)).isSymbolicLink() && await realpath(stagedModules) === rootModules) {
    await unlink(stagedModules);
  }
}
