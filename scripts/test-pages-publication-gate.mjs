import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { publicationDecision, snapshots } from "./lib/pages-publication-gate.mjs";
const sha = "a".repeat(40);
const marker = JSON.stringify({version:1,commit:sha});
const fixture = (overrides={}) => ({
  event:"workflow_run", sha,
  getPublic: async path => Buffer.from(path==="deployment-revision.json"?marker:path),
  readLocal: path => Buffer.from(path), ...overrides
});
test("matching deployed revision and all public snapshots skip build", async () => {
  assert.deepEqual(await publicationDecision(fixture()), {publish:false,reason:"REVISION_AND_SNAPSHOTS_MATCH"});
});
test("manual and push always publish", async () => {
  for (const event of ["workflow_dispatch","push"]) assert.equal((await publicationDecision(fixture({event}))).publish,true);
});
test("changed revision or old marker forces publication", async () => {
  for (const value of [JSON.stringify({version:1,commit:"b".repeat(40)}),JSON.stringify({version:0,commit:sha})]) {
    assert.equal((await publicationDecision(fixture({getPublic:async()=>Buffer.from(value)}))).publish,true);
  }
});
test("missing, invalid or unavailable marker never skips", async () => {
  for (const getPublic of [async()=>{throw Error("404")},async()=>Buffer.from("invalid")]) {
    assert.equal((await publicationDecision(fixture({getPublic}))).publish,true);
  }
});
test("every current-day source is required, even if marker matches", async () => {
  for (const mismatch of snapshots) {
    const decision = await publicationDecision(fixture({getPublic:async path=>Buffer.from(path==="deployment-revision.json"?marker:path===mismatch?"different":path)}));
    assert.deepEqual(decision,{publish:true,reason:"PUBLIC_SNAPSHOT_DIFFERENT",path:mismatch});
  }
});
test("snapshot read failure is not a healthy skip", async () => {
  const decision=await publicationDecision(fixture({getPublic:async path=>{if(path==="deployment-revision.json")return Buffer.from(marker);throw Error("timeout")}}));
  assert.equal(decision.publish,true);
});
const workflow = n=>fs.readFileSync(new URL("../.github/workflows/"+n+".yml",import.meta.url),"utf8");
test("watchdog runs after deploy, with independent schedule; recovery remains independent",()=>{
  const m=workflow("monitor-today-race-data"), r=workflow("recover-today-race-data"), n=fs.readFileSync(new URL("../.github/workflow-archive/notify-slack-quality.yml",import.meta.url),"utf8");
  assert.match(m,/workflows: \["Deploy KURARI DATA LAVO to GitHub Pages"\]/);
  assert.doesNotMatch(m,/workflows:.*Update today race data/);
  assert.match(m,/cron: "59 22-23,0-14 \* \* \*"/);
  assert.doesNotMatch(r,/^  workflow_run:/m);
  assert.match(r,/cron: "43 21-23,0-13 \* \* \*"/);
  assert.match(n,/workflows: \["Monitor today race data quality"\]/);
  assert.match(n,/cron: "12 22,3,9,14 \* \* \*"/);
  assert.match(r,/STALE_QUEUED_RUN_HOLD/);
  assert.match(r,/manualDateAllowed/);
});
test("deploy preserves upstream check and gates expensive work",()=>{
  const d=workflow("deploy");
  assert.match(d,/Check upstream race update was performed/);
  assert.match(d,/ref: main/);
  assert.match(d,/run_followup: \$\{\{ steps.publication_gate.outputs.run_followup \}\}/);
  for (const step of ["Install dependencies","Build for GitHub Pages","Write publication revision into built artifact","Upload GitHub Pages artifact"]) {
    assert.ok(d.includes("- name: "+step+"\n        if: steps.publication_gate.outputs.run_followup == 'true'"));
  }
  assert.match(d,/if: needs.build.outputs.run_followup == 'true'/);
});


test("STEP05-F release flag persists on every approved Pages build only",()=>{
  const d=workflow("deploy");
  assert.match(d,/name: Build for GitHub Pages\n[^]*?env:\n\s+VITE_PREDICTION_IDB_RELEASE: '1'\n\s+run: npm run build:github/);
  assert.equal((d.match(/VITE_PREDICTION_IDB_RELEASE/g)||[]).length,1);
});


test("retired workflows cannot run from main workflow directory",()=>{
  for(const name of ["notify-slack-quality","update-kurari-ex-nightly","check-kurari-ex-nightly-stale","incident-stale-queue-cleanup"]){
    assert.equal(fs.existsSync(new URL("../.github/workflows/"+name+".yml",import.meta.url)),false,name);
    assert.ok(fs.readFileSync(new URL("../.github/workflow-archive/"+name+".yml",import.meta.url),"utf8").includes("name:"),name);
  }
  assert.match(workflow("notify-slack-hits"),/name: Notify Slack Hits/);
  assert.match(workflow("monitor-today-race-data"),/name: Monitor today race data quality/);
  assert.match(workflow("recover-today-race-data"),/STALE_QUEUED_RUN_HOLD/);
});


test("active workflow permission boundaries remain explicit and minimal",()=>{
  const d=workflow("deploy");
  assert.match(d,/^permissions: \{\}$/m);
  assert.match(d,/^  build:\n    permissions:\n      actions: read\n      contents: read\n    if:/m);
  assert.match(d,/^  deploy:\n    permissions:\n      actions: read\n      pages: write\n      id-token: write\n    environment:/m);
  for(const [name,expected] of Object.entries({
    "monitor-today-race-data":["actions: read","contents: read"],
    "recover-today-race-data":["actions: write","contents: read"],
    "notify-slack-hits":["actions: read","contents: write"],
    "update-today-race-data":["actions: read","contents: write"],
    "web-step1-qa":["contents: read"]
  })){
    const s=workflow(name);
    const block=s.match(/^permissions:\n((?:  [a-z-]+: (?:read|write)\n)+)/m);
    assert.ok(block,name);
    assert.deepEqual(block[1].trim().split("\n").map(x=>x.trim()).sort(),expected,name);
    assert.equal((s.match(/^\s*permissions:/gm)||[]).length,1,name);
  }
});
