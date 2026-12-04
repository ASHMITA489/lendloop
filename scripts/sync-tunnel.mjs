#!/usr/bin/env node
/**
 * The free Cloudflare quick tunnel gets a new random URL each time it starts.
 * This reads the current URL from the cloudflared container and points the given
 * Convex deployment's N8N_WEBHOOK_URL at it.
 *
 *   docker compose --profile tunnel up -d
 *   npm run tunnel:sync -- <convex-deployment-name>     e.g. quirky-crab-851
 */
import { execSync } from "node:child_process";

const deployment = process.argv[2];
if (!deployment || !/^[a-z0-9-]+$/.test(deployment)) {
  console.error("Usage: npm run tunnel:sync -- <convex-deployment-name>");
  process.exit(1);
}

const logs = execSync("docker compose logs cloudflared", { stdio: ["ignore", "pipe", "pipe"] }).toString();
const urls = logs.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g);
if (!urls) {
  console.error("No tunnel URL found. Is it running? docker compose --profile tunnel up -d");
  process.exit(1);
}
const webhook = `${urls.at(-1)}/webhook/lendloop-loan-events`;

// The webhook must answer 401 to an unsigned request: proves tunnel -> n8n -> workflow is live.
const res = await fetch(webhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
if (res.status !== 401) {
  console.error(`Expected 401 from ${webhook}, got ${res.status}. Is n8n up and the workflow published?`);
  process.exit(1);
}

execSync(`npx convex env set --deployment ${deployment} N8N_WEBHOOK_URL ${webhook}`, { stdio: "ignore" });
console.log(`N8N_WEBHOOK_URL on ${deployment} -> ${webhook}`);
