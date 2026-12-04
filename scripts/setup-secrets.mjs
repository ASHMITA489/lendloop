#!/usr/bin/env node
/**
 * One-time local setup of the shared secrets between Convex and n8n.
 *
 *   npm run setup:secrets              # local / dev Convex deployment
 *   npm run setup:secrets -- --prod    # extra args are passed to `convex env set`
 *
 * - Writes .env.n8n (git-ignored) with fresh random secrets, unless it exists.
 * - Sets the matching values in the Convex deployment's environment.
 * Secrets are never printed.
 */
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const extraArgs = process.argv.slice(2).join(" ");
const envFile = ".env.n8n";
const hex = () => randomBytes(32).toString("hex");

if (!existsSync(envFile)) {
  const template = readFileSync(".env.n8n.example", "utf8");
  const filled = template
    .replace(/^N8N_ENCRYPTION_KEY=$/m, `N8N_ENCRYPTION_KEY=${hex()}`)
    .replace(/^LENDLOOP_WEBHOOK_SECRET=$/m, `LENDLOOP_WEBHOOK_SECRET=${hex()}`)
    .replace(/^LENDLOOP_INBOUND_SECRET=$/m, `LENDLOOP_INBOUND_SECRET=${hex()}`);
  writeFileSync(envFile, filled);
  console.log(`Created ${envFile} with new random secrets.`);
} else {
  console.log(`${envFile} exists; reusing its secrets.`);
}

const env = Object.fromEntries(
  readFileSync(envFile, "utf8")
    .split(/\r?\n/)
    .filter((line) => /^[A-Z0-9_]+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
);

const toConvex = {
  N8N_WEBHOOK_SECRET: env.LENDLOOP_WEBHOOK_SECRET,
  CONVEX_INBOUND_SECRET: env.LENDLOOP_INBOUND_SECRET,
  APP_URL: env.LENDLOOP_APP_URL,
};
for (const [name, value] of Object.entries(toConvex)) {
  if (!value || !/^[\w:/.-]+$/.test(value)) throw new Error(`Bad value for ${name} in ${envFile}`);
  execSync(`npx convex env set ${extraArgs} ${name} ${value}`, { stdio: "ignore" });
  console.log(`Set ${name} in Convex.`);
}
console.log(
  "\nAlso set where Convex should deliver webhooks, e.g.\n" +
    "  npx convex env set N8N_WEBHOOK_URL http://localhost:5678/webhook/lendloop-loan-events",
);
