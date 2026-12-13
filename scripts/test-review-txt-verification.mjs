import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {verifyReviewTxtBytes as verify} from "../src/lib/reviewTxtVerification.ts";
const original="TEST_ONLY 会場｜2026-12-12\n■ 1R\n登録番号: 000123\nnumericInput: []\n絵文字🚲\n";
test("exact UTF-8 including NC1, leading zeros and whitespace matches; never authorizes deletion",async()=>{
 const a=await verify(original,new Blob([original]));
 assert.equal(a.status,"MATCH");assert.equal(a.sha256,createHash("sha256").update(original).digest("hex"));assert.equal(a.deletableCount,0);
});
test("BOM, CRLF, trailing whitespace, changed same-length text are not normalized",async()=>{
 for(const value of ["\ufeff"+original,original.replaceAll("\n","\r\n"),original.trimEnd(),original.replace("000123","000124")]){
  const a=await verify(original,new Blob([value]));assert.equal(a.status,"MISMATCH");assert.equal(a.sha256,null);assert.equal(a.deletableCount,0);
 }
});
test("empty target and wrong-size file never read contents",async()=>{
 const file={size:1000000000,arrayBuffer(){throw Error("must not read");}};
 assert.equal((await verify("",file)).status,"EMPTY_EXPECTED");assert.equal((await verify(original,file)).status,"MISMATCH");
});
test("file read failure is not a match",async()=>{
 await assert.rejects(verify(original,{size:new Blob([original]).size,arrayBuffer(){throw Error("unreadable");}}));
});
test("UI explicitly distinguishes file comparison from retirement and keeps existing TXT",async()=>{
 const ui=await readFile("src/pages/ReviewTxtVerification.tsx","utf8"),page=await readFile("src/pages/ReviewPage.tsx","utf8");
 assert(ui.includes("削除許可にはなりません"));assert(ui.includes("outcome?.expected===expected"));assert(ui.includes("追加必須の手順ではありません"));
 assert(!/localStorage\.(setItem|removeItem|clear)|sessionStorage|fetch\(|indexedDB/.test(ui));assert.equal((page.match(/<ReviewTxtVerification /g)||[]).length,2);
 assert(page.includes('type: "predictions"'));assert(page.includes('type: "results"'));
});
