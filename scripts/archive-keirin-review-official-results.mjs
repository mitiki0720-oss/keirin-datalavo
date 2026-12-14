import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isOfficialResultOnHold } from "../src/lib/officialResultConflict.mjs";
import { verifyStoredOfficialConflict } from "./plan-official-result-conflict-isolation.mjs";

const RESULT_FILE = "public/data/races/keirin-jp-results.generated.json";
const ENTRIES_FILE = "public/data/races/keirin-jp-entries.generated.json";
const OUTPUT_ROOT = "public/data/review-page/official-results";
const cleanName = (value) => String(value ?? "").normalize("NFKC").replace(/\s+/gu, "");

function assertSource(document, date, label, type) {
  if (document?.date !== date || document.source?.provider !== "KEIRIN.JP"
    || document.source.endpoint !== "/pc/json" || document.source[type] !== (type === "entryType" ? "JSJ006" : "JSJ048")
    || !Number.isFinite(Date.parse(document.source.fetchCompletedAt ?? ""))
    || document.errorCount !== 0 || !Array.isArray(document.venues)
    || document.venueCount !== document.venues.length || !Number.isInteger(document.raceCount)
    || document.raceCount <= 0) {
    throw new Error(`${label}: official source, date, fetch, or count unavailable`);
  }
}

function raceMap(document, date, label) {
  const races = new Map();
  const venues = new Set();
  for (const venue of document.venues) {
    const code = String(venue.venueCode ?? "");
    if (venue.date !== date || !/^\d{2}$/u.test(code) || !cleanName(venue.venueName)
      || venues.has(code) || !Array.isArray(venue.races)) {
      throw new Error(`${label}: venue identity or date mismatch`);
    }
    venues.add(code);
    for (const race of venue.races) {
      const key = `${code}:${race.raceNumber}`;
      if (!Number.isInteger(race.raceNumber) || race.raceNumber < 1 || races.has(key)) {
        throw new Error(`${label}: duplicate or invalid race ${key}`);
      }
      races.set(key, { venue, race });
    }
  }
  if (races.size !== document.raceCount) throw new Error(`${label}: race count mismatch`);
  return races;
}

function riderMap(rows, label) {
  if (!Array.isArray(rows) || rows.length < 5) throw new Error(`${label}: rider rows incomplete`);
  const byCar = new Map();
  const registrations = new Set();
  for (const row of rows) {
    const car = String(row.carNo ?? "");
    const reg = String(row.registrationNo ?? "");
    if (!/^[1-9]$/u.test(car) || !/^\d{6}$/u.test(reg) || reg === "000000" || !cleanName(row.name)
      || byCar.has(car) || registrations.has(reg)) {
      throw new Error(`${label}: duplicate or unidentified rider`);
    }
    byCar.set(car, row);
    registrations.add(reg);
  }
  return byCar;
}

// A cancelled race is terminal material, never a confirmed finish or a paid ticket.
export function verifiedArchiveCancellation(race) {
  if (race.operationStatus !== "cancelled" || race.resultStatus !== "pending" ||
      race.resultCode !== 0 || race.resultVisible !== false ||
      !Array.isArray(race.finishOrder) || race.finishOrder.length !== 0 ||
      race.payout2tan !== null || race.payout3tan !== null ||
      race.officialPublicationState?.kind !== "cancelled") return false;
  const notes = [...String(race.officialPublicationState.note ?? "").normalize("NFKC").matchAll(/(\d+(?:\s*[,、・]\s*\d+)*)\s*(?:レース|R)\s*は中止(?:となりました|となります|です)?[。.]?/gu)];
  if (!notes.some(m=>m[1].split(/\s*[,、・]\s*/).map(Number).includes(race.raceNumber))) return false;
  const types=["bracketQuinella","bracketExacta","quinella","exacta","trio","trifecta","wide"];
  if (!race.payouts || Object.keys(race.payouts).length !== types.length) return false;
  let refund=0;
  for (const key of types) {
    const rows=race.payouts[key];
    if (!Array.isArray(rows)||rows.length!==1||rows[0]?.combination!==""||rows[0]?.payoutYen!==null||
      !["【全返還】","【未発売】"].includes(rows[0]?.payoutDisplay)) return false;
    if(rows[0].payoutDisplay==="【全返還】") refund++;
  }
  return refund>0;
}

export function verifyReviewOfficialArchive(results, entries, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) throw new Error("--expect-date=YYYY-MM-DD is required");
  assertSource(results, date, "results", "listType");
  assertSource(entries, date, "entries", "entryType");
  const cancelled = results.cancelledRaceCount ?? 0;
  if (!Number.isSafeInteger(cancelled)||cancelled<0||
    results.confirmedRaceCount + cancelled !== results.raceCount || results.pendingRaceCount !== cancelled
    || results.partialRaceCount !== 0 || entries.entryRaceCount !== entries.raceCount
    || entries.missingRaceCount !== 0 || entries.raceCount !== results.raceCount) {
    throw new Error("official results or entries are not complete");
  }
  const resultRaces = raceMap(results, date, "results");
  const entryRaces = raceMap(entries, date, "entries");
  if (resultRaces.size !== entryRaces.size) throw new Error("official race sets differ");
  let cancelledCount=0;
  for (const [key, { venue, race }] of resultRaces) {
    if (race.officialResultConflict) verifyStoredOfficialConflict(race, `${date}:${key}`);
    if (isOfficialResultOnHold(race)) throw new Error(`unresolved official result conflict: ${date}:${key}`);
    const officialEntry = entryRaces.get(key);
    if (!officialEntry || cleanName(venue.venueName) !== cleanName(officialEntry.venue.venueName)
      || officialEntry.race.entryStatus !== "available") {
      throw new Error(`official race identity or status mismatch: ${key}`);
    }
    const starters = riderMap(officialEntry.race.entries, `entries ${key}`);
    if (race.operationStatus==="cancelled") {
      if(!verifiedArchiveCancellation(race)) throw new Error(`unverified cancellation: ${key}`);
      if([...starters.values()].some(starter=>starter.source!=="KEIRIN.JP:JSJ006")) throw new Error(`unverified cancellation entries: ${key}`);
      cancelledCount++;
      continue;
    }
    if(race.resultStatus!=="confirmed"||race.operationStatus!=="finished") throw new Error(`official race status mismatch: ${key}`);
    const finishers = riderMap(race.finishOrder, `results ${key}`);
    if (starters.size !== finishers.size) throw new Error(`official rider count mismatch: ${key}`);
    for (const [car, finisher] of finishers) {
      const starter = starters.get(car);
      if (!starter || starter.source !== "KEIRIN.JP:JSJ006"
        || starter.registrationNo !== finisher.registrationNo
        || cleanName(starter.name) !== cleanName(finisher.name)) {
        throw new Error(`official rider identity mismatch: ${key} car ${car}`);
      }
    }
  }
  if(cancelledCount!==cancelled) throw new Error("cancelled race count mismatch");
  return { raceCount: resultRaces.size, venueCount: results.venueCount, cancelledCount };
}

export async function archiveReviewOfficialResults({ date, resultFile = RESULT_FILE,
  entriesFile = ENTRIES_FILE, outputRoot = OUTPUT_ROOT } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date ?? "")) throw new Error("--expect-date=YYYY-MM-DD is required");
  const [bytes, entryBytes] = await Promise.all([readFile(resultFile), readFile(entriesFile)]);
  const summary = verifyReviewOfficialArchive(JSON.parse(bytes.toString("utf8")),
    JSON.parse(entryBytes.toString("utf8")), date);
  const output = path.join(outputRoot, `${date}.generated.json`);
  const compareExisting = async () => {
    const existing = await readFile(output).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (existing && !existing.equals(bytes)) throw new Error(`archive conflict; existing file preserved: ${output}`);
    return existing;
  };
  let status = "unchanged";
  if (!(await compareExisting())) {
    await mkdir(outputRoot, { recursive: true });
    try {
      await writeFile(output, bytes, { flag: "wx" });
      status = "created";
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (!(await compareExisting())) throw new Error(`archive race while writing: ${output}`);
    }
  }
  const readback=await readFile(output);
  if(!readback.equals(bytes)) throw new Error("archive readback mismatch");
  return { status, output, date, ...summary, sha256: createHash("sha256").update(bytes).digest("hex") };
}

// Rollover is independent of the final/backfill cron. Never replace a prior archive.
// A not-yet-complete or conflicting snapshot is preserved separately, not selected
// as the canonical Review result and not counted as a settled result.
export async function preserveReviewArchiveBeforeRollover({ currentDate, resultFile=RESULT_FILE,
  entriesFile=ENTRIES_FILE, outputRoot=OUTPUT_ROOT, evidenceRoot="public/data/review-page/official-results-unresolved" }={}) {
  const validDate=value=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
  if(!validDate(currentDate))throw new Error("invalid rollover date");
  const bytes=await readFile(resultFile);
  const snapshot=JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/u,""));
  const date=snapshot.date;
  if(!validDate(date)||date>currentDate)throw new Error("invalid or future result snapshot");
  if(date===currentDate)return {status:"same-day",date};
  assertSource(snapshot,date,"rollover results","listType");
  raceMap(snapshot,date,"rollover results");
  const existingPath=path.join(outputRoot,date+".generated.json");
  const existing=await readFile(existingPath).catch(error=>{if(error.code==="ENOENT")return null;throw error;});
  if(existing?.equals(bytes))return {status:"already-preserved",date};
  if(existing){
    const original=JSON.parse(existing.toString("utf8").replace(/^\uFEFF/u,""));
    assertSource(original,date,"existing archive","listType");
    raceMap(original,date,"existing archive");
    if(JSON.stringify(original.venues)===JSON.stringify(snapshot.venues))return {status:"existing-material-identical",date};
  }
  let reason;
  try { return await archiveReviewOfficialResults({date,resultFile,entriesFile,outputRoot}); }
  catch(error){reason=String(error.message??error);}
  // Already published normalized source only; no private raw API response or
  // browser predictions. Preserve exact bytes, including explicit pending states.
  if(/encp=|encPara|touhyouLivePara|fnI91TdVAK41Vyxrjvt6v/iu.test(bytes.toString("utf8")))throw new Error("unsafe rollover source");
  const sha256=createHash("sha256").update(bytes).digest("hex");
  const output=path.join(evidenceRoot,date+"."+sha256+".generated.json");
  await mkdir(evidenceRoot,{recursive:true});
  try { await writeFile(output,bytes,{flag:"wx"}); }
  catch(error){if(error.code!=="EEXIST")throw error;}
  if(!(await readFile(output)).equals(bytes))throw new Error("rollover evidence readback mismatch");
  return {status:"unresolved-evidence-preserved",date,output,sha256,reason};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const date = process.argv.find((arg) => arg.startsWith("--expect-date="))?.slice("--expect-date=".length);
  const resultFile = process.argv.find((arg) => arg.startsWith("--file="))?.slice("--file=".length);
  const entriesFile = process.argv.find((arg) => arg.startsWith("--entries-file="))?.slice("--entries-file=".length);
  const rolloverDate=process.argv.find(arg=>arg.startsWith("--rollover-before="))?.slice("--rollover-before=".length);
  (rolloverDate ? preserveReviewArchiveBeforeRollover({currentDate:rolloverDate,resultFile,entriesFile}) : archiveReviewOfficialResults({ date, resultFile, entriesFile }))
    .then((result) => console.log(JSON.stringify(result)))
    .catch((error) => { console.error(error); process.exitCode = 1; });
}
