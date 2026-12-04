#!/usr/bin/env node
/**
 * Exports the LendLoop workflows from the running n8n container into
 * n8n/workflows/, stripping runtime and instance data so the files are safe and
 * stable to commit:
 *   - staticData (e.g. remembered event ids), shared (owner/project),
 *     version counters and timestamps
 *   - active is forced to false: activation is an explicit step (npm run n8n:publish)
 * Credentials are referenced by id/name only; n8n never exports their data here.
 *
 *   npm run n8n:export
 */
import { execSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FILES = {
  lendloopNotify01: "01-request-notification.json",
  lendloopRemind01: "02-overdue-reminders.json",
  lendloopErrors01: "03-error-handler.json",
};
const KEEP = ["id", "name", "nodes", "connections", "settings", "meta", "pinData", "tags"];

const sh = (cmd) => execSync(cmd, { stdio: ["ignore", "pipe", "inherit"] }).toString();
const tmp = mkdtempSync(join(tmpdir(), "n8n-export-"));
try {
  sh('docker compose exec -T n8n sh -c "rm -rf /tmp/wfexport && mkdir -p /tmp/wfexport"');
  sh("docker compose exec -T n8n n8n export:workflow --all --separate --output=/tmp/wfexport");
  sh(`docker compose cp n8n:/tmp/wfexport/. "${tmp}"`);

  for (const file of readdirSync(tmp)) {
    const wf = JSON.parse(readFileSync(join(tmp, file), "utf8"));
    const target = FILES[wf.id];
    if (!target) continue; // not a LendLoop workflow
    const clean = Object.fromEntries(KEEP.filter((k) => k in wf).map((k) => [k, wf[k]]));
    clean.active = false;
    clean.pinData = {};
    writeFileSync(join("n8n", "workflows", target), JSON.stringify(clean, null, 2) + "\n");
    console.log(`exported ${wf.name} -> n8n/workflows/${target}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
