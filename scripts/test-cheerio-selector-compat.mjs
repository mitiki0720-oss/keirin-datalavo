import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { load } from "cheerio";
const require=createRequire(import.meta.url);
// Synthetic fixtures. No network, no production data writes.
const html=`<html><body><input id="dispYearData" value="2026"><div><button onclick="location.href='?jocd=38'"><p>静岡</p></button></div><div class="dayDataDiv0201"><table class="race_tbl"><tr><td class="kikan">12/15～12/17</td><td class="grade"><img src="/grade/ico_f2.png"></td></tr><tr><td>試験</td></tr></table></div><dl><dt>並び予想</dt><dd><div class="line_position"><i class="icon_p"><span>1</span></i><i class="icon_p"><span>4</span></i></div></dd></dl></body></html>`;
for(const [mode,loader] of [["ESM",load],["CommonJS",require("cheerio").load]]){
 test(mode+" production selector patterns and traversal",()=>{
  const $=loader(html);
  assert.equal($("#dispYearData").val(),"2026");
  assert.equal($("[onclick*='jocd=']").find("p").first().text(),"静岡");
  const panel=$(".dayDataDiv0201");
  assert.equal(panel.prev().find("[onclick*='jocd=']").length,1);
  assert.equal(panel.find("table.race_tbl").find(".grade img[src]").attr("src"),"/grade/ico_f2.png");
  assert.equal(panel.find("tr").last().find("td").text(),"試験");
  assert.deepEqual($("dt").filter((_,e)=>$(e).text()==="並び予想").next("dd").find(".line_position .icon_p").toArray().map(e=>$(e).find("span").text()),["1","4"]);
  assert.equal($("tr:has(td.kikan)").length,1);
  assert.equal($("tr:not(:has(td.kikan))").length,1);
  assert.equal($("td:contains('試験')").length,1);
  assert.equal($("tr:eq(1)").find("td").text(),"試験");
  assert.throws(()=>$("div["));
 });
}
test("Cheerio remains 1.x; all locked css-what instances are fixed",()=>{
 const fs=require("node:fs");
 const lock=JSON.parse(fs.readFileSync(new URL("../package-lock.json",import.meta.url),"utf8"));
 assert.match(lock.packages["node_modules/cheerio"].version,/^1\./);
 const entries=Object.entries(lock.packages).filter(([k])=>k.endsWith("/css-what"));
 assert.ok(entries.length);
 for(const [k,v] of entries)assert.equal(v.version,"8.1.0",k);
});
