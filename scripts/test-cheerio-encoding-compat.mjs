import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as cheerio from "cheerio";
const require=createRequire(import.meta.url);
const expected="静岡競輪・選手名：山田太郎";
const sjis=Buffer.from("3c68746d6c3e3c686561643e3c6d65746120636861727365743d2253686966745f4a4953223e3c2f686561643e3c626f64793e3c703e90c389aa8ba397d6814591498ee896bc81468e52936391be98593c2f703e3c2f626f64793e3c2f68746d6c3e","hex");
const utf8=Buffer.from('<html><head><meta charset="utf-8"></head><body><p>'+expected+'</p></body></html>');
for(const [mode,api] of [["ESM",cheerio],["CommonJS",require("cheerio")]]){
 for(const [label,bytes] of [["UTF-8",utf8],["Shift_JIS",sjis],["UTF-8 BOM",Buffer.concat([Buffer.from([239,187,191]),utf8])]]){
  test(mode+" "+label+" buffer and decoded text",()=>{
   assert.equal(api.loadBuffer(bytes)("p").text(),expected);
   const encoding=label==="Shift_JIS"?"shift_jis":"utf-8";
   assert.equal(api.load(new TextDecoder(encoding,{fatal:true}).decode(bytes))("p").text(),expected);
  });
  test(mode+" "+label+" chunked stream",async()=>{
   const text=await new Promise((resolve,reject)=>{
    const stream=api.decodeStream({},(err,$)=>err?reject(err):resolve($("p").text()));
    stream.on("error",reject);
    for(let i=0;i<bytes.length;i+=7)stream.write(bytes.subarray(i,i+7));
    stream.end();
   });
   assert.equal(text,expected);
  });
 }
}
