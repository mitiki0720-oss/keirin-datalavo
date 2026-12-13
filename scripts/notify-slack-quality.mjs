import fs from "node:fs";
import path from "node:path";
import {planQualityAlerts,validateLedger,completeDelivery,buildQualityMessage} from "./lib/quality-slack-alerts.mjs";
const [mode,stateFile,metaFile,reportFile,planFile]=process.argv.slice(2);
const read=p=>JSON.parse(fs.readFileSync(p,"utf8"));
const write=(p,x)=>fs.writeFileSync(p,JSON.stringify(x,null,2)+"\n");
const optional=p=>{try{return read(p)}catch{return null}};
const owner=process.env.GITHUB_RUN_ID+":"+process.env.GITHUB_RUN_ATTEMPT;
const ledger=validateLedger(read(stateFile)),now=new Date();
const webhook=process.env.SLACK_QUALITY_WEBHOOK_URL||process.env.SLACK_WEBHOOK_URL;
if(mode==="prepare") {
  if(!webhook)throw Error("Quality Slack webhook not configured; no reservation");
  const meta=optional(metaFile),report=optional(reportFile),plan=planQualityAlerts({ledger,report,meta,now,owner});
  // Do not attach stale counts to an unavailable-monitor notification.
  const payload=plan.events.length?buildQualityMessage(plan.events,{report:plan.trusted?report:null,meta,now}):null;
  write(stateFile,plan.ledger);
  write(planFile,{schema:"quality-alert-plan-v1",owner,events:plan.events,payload});
  console.log("Quality alert plan: "+plan.reason+"; events="+plan.events.length+"; dedicated webhook="+Boolean(process.env.SLACK_QUALITY_WEBHOOK_URL));
} else if(mode==="deliver") {
  if(process.env.QUALITY_RESERVATION_PERSISTED!=="true")throw Error("Persist quality reservation before sending");
  const plan=read(planFile);
  if(plan.schema!=="quality-alert-plan-v1"||plan.owner!==owner||!Array.isArray(plan.events))throw Error("Invalid quality delivery plan");
  if(!plan.events.length){console.log("No new quality alert events");process.exit(0);}
  const d=ledger.deliveries[owner];
  if(!d||d.status!=="reserved"||JSON.stringify(d.events)!==JSON.stringify(plan.events))throw Error("Missing or mismatched quality reservation");
  if(!webhook)throw Error("Webhook unavailable after reservation; manual review");
  let ok=false;
  try {
    const url=new URL(webhook);
    if(url.protocol!=="https:"||!["hooks.slack.com","hooks.slack-gov.com"].includes(url.hostname)||url.username||url.password||!url.pathname.startsWith("/services/"))throw Error("Invalid webhook destination");
    const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(plan.payload),signal:AbortSignal.timeout(15000),redirect:"error"});
    ok=response.ok&&(await response.text()).trim()==="ok";
    console.log("Slack quality POST HTTP status="+response.status+"; accepted="+ok);
  }catch{console.error("Slack quality POST result unavailable; no automatic retry");}
  write(stateFile,completeDelivery(ledger,owner,ok,new Date()));
  if(!ok)throw Error("Quality alert delivery uncertain; reservation retained; manual review required");
}else throw Error("Use prepare or deliver");
