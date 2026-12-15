import fs from "node:fs";
const [file,scope,exitCode]=process.argv.slice(2);
if(!file||!["all","production"].includes(scope)||!/^\d+$/.test(exitCode??"")) throw Error("invalid audit arguments");
const report=JSON.parse(fs.readFileSync(file,"utf8"));
const counts=report.metadata?.vulnerabilities;
if(report.error||report.auditReportVersion!==2||!counts||!report.vulnerabilities||!Number.isSafeInteger(counts.total)||counts.total<0||!["low","moderate","high","critical","info"].every(k=>Number.isSafeInteger(counts[k])&&counts[k]>=0)||!["0","1"].includes(exitCode)) throw Error("npm audit unavailable or malformed: "+scope);
console.log("DEPENDENCY_AUDIT",JSON.stringify({scope,exitCode:Number(exitCode),counts,dependencies:report.metadata.dependencies,vulnerabilities:Object.entries(report.vulnerabilities).map(([name,v])=>({name,severity:v.severity,isDirect:v.isDirect,range:v.range,nodes:v.nodes,via:v.via,fixAvailable:v.fixAvailable}))}));
if(counts.total>0)console.log("::warning::Existing npm vulnerabilities in "+scope+": "+JSON.stringify(counts)+"; remediation required separately. This report is not a security pass.");
else console.log("No vulnerabilities reported for "+scope+" by this registry audit.");
