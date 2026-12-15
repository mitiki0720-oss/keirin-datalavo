import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const root=new URL("../.github/",import.meta.url);
const files=["deploy.yml","monitor-today-race-data.yml","notify-slack-hits.yml","recover-today-race-data.yml","update-today-race-data.yml","web-step1-qa.yml"];
const reviewed={
"actions/checkout":"fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09",
"actions/setup-node":"a0853c24544627f65ddf259abe73b1d18a591444",
"actions/github-script":"ed597411d8f924073f98dfc5c65a23a2325f34cd",
"actions/upload-artifact":"b7c566a772e6b6bfb58ed0dc250532a479d7789f",
"actions/upload-pages-artifact":"fc324d3547104276b827a68afc52ff2a11cc49c9",
"actions/deploy-pages":"368f82528645a54fb793d4d04e342629a3f51346"
};
test("six active workflows and local conflict evidence action use only reviewed immutable runtime pins",()=>{
assert.deepEqual(fs.readdirSync(new URL("workflows/",root)).filter(n=>/\.ya?ml$/.test(n)).sort(),[...files].sort());
const seen=new Set();
for(const path of [...files.map(n=>"workflows/"+n),"actions/official-conflict-artifact/action.yml"]){
 const s=fs.readFileSync(new URL(path,root),"utf8");
 for(const m of s.matchAll(/^\s*(?:-\s*)?uses:\s*([^\s#]+)/gm)){
  if(m[1]==="./.github/actions/official-conflict-artifact")continue;
  const [name,sha]=m[1].split("@");
  assert.ok(Object.hasOwn(reviewed,name),path+" "+name);
  assert.equal(sha,reviewed[name],path+" "+name);
  seen.add(name);
 }
}
assert.equal(seen.size,Object.keys(reviewed).length);
});
