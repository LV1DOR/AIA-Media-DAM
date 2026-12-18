import { spawnSync } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { ZipArchive } from "archiver";
const root = ".local/branding-reference";
await mkdir(root, { recursive: true });
const run = (args, env) => {
  const r = spawnSync("corepack", ["pnpm", ...args], {
    stdio: "inherit",
    shell: process.platform === "win32",
    env,
  });
  if (r.status !== 0)
    throw Error("Branding capture command failed: " + args.join(" "));
};
const normal = { ...process.env };
delete normal.AIA_API_INTERNAL_URL;
try {
  run(["build"], { ...normal, AIA_API_INTERNAL_URL: "http://127.0.0.1:4522" });
  run(["exec", "playwright", "test", "branding.spec.ts"], {
    ...normal,
    AIA_BRANDING_CAPTURE: "1",
  });
} finally {
  run(["build"], normal);
}
const manifest = JSON.parse(await readFile(root + "/screens.json", "utf8"));
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
await writeFile(
  root + "/index.html",
  `<!doctype html><meta charset="utf-8"><title>AIA branding references</title><style>body{font:16px system-ui;margin:2rem;color:#222}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:2rem}img{width:100%;height:280px;object-fit:contain;object-position:top;border:1px solid #ccc}a{color:inherit}small{display:block;color:#666}</style><h1>AIA Media and Transfer branding references</h1><p>Current interface with synthetic content only. Full-resolution PNG files are unchanged screenshots. English and European Portuguese are included.</p><main>${manifest.screens.map((s) => `<article><h2>${escape(s.title)}</h2><small>${escape(s.locale)} · ${s.width}px</small><a href="${escape(s.file)}"><img loading="lazy" src="${escape(s.file)}" alt="${escape(s.title)}"></a></article>`).join("")}</main>`,
);
await writeFile(
  root + "/README.md",
  `# AIA branding reference pack\n\nCaptured from optimized application builds with isolated synthetic fixtures. No production photographs, identities, active invitations or MFA secrets are included. Any QR codes are synthetic and grant no real access.\n\nOpen index.html to browse all screenshots; PNGs retain full resolution. screens.json lists the states, language and viewport.\n\nPrimary branding files: apps/media-web/public/aia-logo.png and apps/transfer-web/public/aia-logo.png; circuit-golden-hour.png in the same directories; packages/ui/src/styles.css, redesign.css and unified.css for palette/layout; packages/ui/src/components/files/sidebar.tsx and shared index.tsx for product marks; public sign-in images are separately controlled in administrator Settings. Both languages use packages/ui/src/lib/pt-PT.ts. No private library media should be copied into public branding assets.\n`,
);
const out = createWriteStream(root + "/AIA-branding-reference.zip"),
  zip = new ZipArchive({ zlib: { level: 6 } });
const complete = new Promise((resolve, reject) => {
  out.on("close", resolve);
  out.on("error", reject);
  zip.on("error", reject);
});
zip.pipe(out);
for (const name of [
  "index.html",
  "README.md",
  "screens.json",
  ...manifest.screens.map((s) => s.file),
])
  zip.file(root + "/" + name, { name });
await zip.finalize();
await complete;
console.log(
  JSON.stringify({
    brandingPack: root + "/AIA-branding-reference.zip",
    screens: manifest.screens.length,
    scope: manifest.scope,
  }),
);
