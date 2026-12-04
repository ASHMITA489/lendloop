#!/usr/bin/env node
/**
 * Fails (exit 1) if committed files look like they contain secrets.
 * Focus: exported n8n workflow/credential JSON, plus all source and config.
 *   npm run check:secrets
 */
import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
// Git-ignored local state (secrets are expected there and never committed).
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "_generated", ".vercel", ".convex", "coverage"]);
const SKIP_FILES = [/^\.env(?!\..*example$)/, /package-lock\.json$/, /\.ico$/, /\.png$/, /\.svg$/];
const EXTENSIONS = /\.(json|ts|tsx|mjs|js|yml|yaml|md|example)$/;

const RULES = [
  { name: "Clerk secret key", re: /sk_(test|live)_[A-Za-z0-9]{20,}/ },
  { name: "Private key block", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: "AWS access key", re: /AKIA[0-9A-Z]{16}/ },
  { name: "Long hex secret (32+ bytes)", re: /\b[a-f0-9]{64,}\b/ },
  { name: "Non-empty password field", re: /"password"\s*:\s*"[^"]+"/ },
  { name: "Inline Authorization header value", re: /"(Bearer|Basic) [A-Za-z0-9._~+/=-]{16,}"/ },
  { name: "Convex deploy key", re: /(prod|dev|preview):[a-z0-9-]+\|[A-Za-z0-9=]{20,}/ },
];

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

/** Files git would commit (tracked + untracked-but-not-ignored); falls back to a walk. */
function* candidateFiles() {
  try {
    const out = execSync("git ls-files --cached --others --exclude-standard", {
      stdio: ["ignore", "pipe", "ignore"],
    }).toString();
    for (const rel of out.split("\n").filter(Boolean)) {
      if (rel.split("/").some((part) => SKIP_DIRS.has(part))) continue;
      if (existsSync(rel)) yield join(ROOT, rel);
    }
  } catch {
    yield* walk(ROOT);
  }
}

const findings = [];
let scanned = 0;
for (const file of candidateFiles()) {
  const rel = relative(ROOT, file).replaceAll("\\", "/");
  const base = rel.split("/").pop();
  if (SKIP_FILES.some((re) => re.test(base)) || !EXTENSIONS.test(base)) continue;
  if (rel === "scripts/check-secrets.mjs") continue; // contains the patterns themselves
  scanned++;
  readFileSync(file, "utf8")
    .split(/\r?\n/)
    .forEach((line, i) => {
      for (const rule of RULES) {
        if (rule.re.test(line)) findings.push(`${rel}:${i + 1}  ${rule.name}`);
      }
    });
}

if (findings.length > 0) {
  console.error(`Possible secrets found:\n  ${findings.join("\n  ")}`);
  process.exit(1);
}
console.log(`No secrets found in ${scanned} files.`);
