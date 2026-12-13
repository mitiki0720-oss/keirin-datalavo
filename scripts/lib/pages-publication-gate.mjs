import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const base = "https://mitiki0720-oss.github.io/keirin-datalavo/";
const revisionPath = "deployment-revision.json";
export const snapshots = ["data/races/today.generated.json", "data/races/keirin-jp-entries.generated.json", "data/races/keirin-jp-results.generated.json"];
const shaPattern = /^[a-f0-9]{40}$/;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const currentSha = () => execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

// A skip requires independently reading the exact deployed commit AND public
// bytes of all three current-day sources. Any uncertainty requests publication.
export async function publicationDecision({event, sha, getPublic, readLocal}) {
  if (event !== "workflow_run") return { publish: true, reason: "MANUAL_OR_PUSH" };
  if (!shaPattern.test(sha)) return { publish: true, reason: "INVALID_LOCAL_REVISION" };
  try {
    const marker = JSON.parse((await getPublic(revisionPath)).toString("utf8"));
    if (marker?.version !== 1 || marker?.commit !== sha) return { publish: true, reason: "REVISION_NOT_MATCHED" };
    for (const path of snapshots) {
      if (hash(await getPublic(path)) !== hash(await readLocal(path))) {
        return { publish: true, reason: "PUBLIC_SNAPSHOT_DIFFERENT", path };
      }
    }
    return { publish: false, reason: "REVISION_AND_SNAPSHOTS_MATCH" };
  } catch {
    return { publish: true, reason: "PUBLIC_READBACK_UNVERIFIED" };
  }
}

async function getPublic(path) {
  const url = new URL(path, base);
  url.searchParams.set("publication_check", String(Date.now()));
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Error("Public readback HTTP " + response.status);
  return Buffer.from(await response.arrayBuffer());
}

async function main() {
  const sha = currentSha();
  if (process.argv[2] === "write") {
    if (!shaPattern.test(sha)) throw Error("Invalid build revision");
    fs.writeFileSync("dist/" + revisionPath, JSON.stringify({ version: 1, commit: sha }) + "\n");
    return;
  }
  if (process.argv[2] !== "check" || !process.env.GITHUB_OUTPUT) throw Error("Invalid publication gate invocation");
  const decision = await publicationDecision({ event: process.env.PUBLICATION_EVENT, sha, getPublic,
    readLocal: path => fs.readFileSync("public/" + path) });
  console.log(JSON.stringify(decision));
  fs.appendFileSync(process.env.GITHUB_OUTPUT, "run_followup=" + String(decision.publish) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
