// Historical audit remains unchanged; compare the exact pre-existing mismatch on both trees.
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from "node:child_process";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {auditReviewPageResultOutputContract} from "./audit-review-page-result-output-contract.mjs";
const base="32b2ad275c7bf412b04d85f3393b7f87106f0a3d";
const expected=["markerIntegrated","structuredSourceOnly","linksIntegrated"].map(x=>"result output contract check failed: "+x);
const dir=mkdtempSync(path.join(tmpdir(),"index08-old-contract-"));
try {
 for(const file of ["scripts/audit-review-page-result-output-contract.mjs","src/lib/reviewResultOutputContract.ts","src/pages/ReviewPage.tsx","docs/kurari-ex/review-page-result-output-implementation.md"]){
  const dest=path.join(dir,file);mkdirSync(path.dirname(dest),{recursive:true});writeFileSync(dest,execFileSync("git",["show",base+":"+file]));
 }
 const old=spawnSync(process.execPath,["--input-type=module","-e",'import {auditReviewPageResultOutputContract as audit} from "./scripts/audit-review-page-result-output-contract.mjs"; console.log(JSON.stringify(await audit({printOutput:false})));'],{cwd:dir,encoding:"utf8"});
 assert.equal(old.status,0,old.stderr);
 const before=JSON.parse(old.stdout),after=await auditReviewPageResultOutputContract({printOutput:false});
 assert.deepEqual(before.reviewPageResultOutputSummary.failures,expected);
 assert.deepEqual(after.reviewPageResultOutputSummary.failures,expected);
 assert.deepEqual(after.reviewPageResultOutputRecord.checks,before.reviewPageResultOutputRecord.checks);
 assert.equal(after.reviewPageResultOutputSummary.finalStatus,"REVIEW_PAGE_RESULT_OUTPUT_CONTRACT_AUDIT_FAIL");
 console.log(JSON.stringify({status:"KNOWN_PREEXISTING_LEGACY_AUDIT_FAIL_UNCHANGED",before:before.reviewPageResultOutputRecord.checks,after:after.reviewPageResultOutputRecord.checks,failures:expected},null,2));
} finally {rmSync(dir,{recursive:true,force:true});}
