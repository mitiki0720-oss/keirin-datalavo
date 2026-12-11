import { isOfficialResultOnHold, withOfficialResultHold } from "./officialResultConflict.mjs";
const clean = value => String(value ?? "").trim();
const normalizedName = value => clean(value).normalize("NFKC").replace(/\s+/gu, "");

const payoutLabels = {
  quinella: "2車複",
  exacta: "2車単",
  trio: "3連複",
  trifecta: "3連単",
  wide: "ワイド",
};

export function normalizeOfficialFinishStatus(row) {
  const items = [
    ...(row.kojinState ? [{ kojinState: row.kojinState, tyakuNote: row.tyakuNote }] : []),
    ...(Array.isArray(row.kojinStateItemSubData) ? row.kojinStateItemSubData : []),
  ];
  const labels = items.map((item) => {
    const state = clean(item.kojinState);
    const note = clean(item.tyakuNote);
    return state ? `${state}${note ? `（${note}）` : ""}` : note;
  }).filter(Boolean);
  const rank = clean(row.tyaku);
  if (rank && !/^\d+$/.test(rank) && !labels.some((label) => label === rank || label.startsWith(`${rank}（`))) labels.unshift(rank);
  return [...new Set(labels)].join(" / ");
}

export function isOfficialNonFinisherStatus(status) {
  const labels = clean(status).split(" / ").map((label) => label.replace(/（.*）$/u, ""));
  const hasDisqualification = labels.some((label) => ["失格", "失"].includes(label));
  const hasExplicitRetirement=labels.some(label=>["事故棄権","故障棄権","落車棄権","棄権","棄"].includes(label));
  // Re-entry describes the incident, not a final placing: accept it only with an explicit disqualification.
  return labels.length > 0 && labels.every((label) =>
    ["失格", "落車棄権", "事故棄権", "故障棄権", "落車", "棄権", "欠場", "欠車", "失", "落", "棄", "欠"].includes(label)
    || (label === "落再入" && hasDisqualification)
    || (["故","故障","車体故障","事故"].includes(label) && hasExplicitRetirement));
}

export function officialResultToTodayRace(officialResult, officialEntries, sourceFetchedAt = "") {
  if (isOfficialResultOnHold(officialResult)) return withOfficialResultHold({}, officialResult.officialResultConflict);
  if (officialResult?.resultStatus !== "confirmed") return null;
  const rows = Array.isArray(officialResult.finishOrder) ? officialResult.finishOrder : [];
  if (rows.some((row) => /^\d+$/.test(clean(row.rank))
    ? /失格|棄権|欠場|欠車/.test(clean(row.status))
    : !isOfficialNonFinisherStatus(row.status))) return null;
  if (new Set(rows.map((row) => clean(row.carNo))).size !== rows.length ||
      new Set(rows.map((row) => clean(row.registrationNo))).size !== rows.length) {
    throw new Error("official result/entry identity conflict");
  }
  const rankedRows = rows.filter((row) => /^\d+$/.test(clean(row.rank)));
  if (rankedRows.length < 3) return null;
  let lastRank = 0;
  for (const [index, row] of rankedRows.entries()) {
    const rank = Number(row.rank);
    if (rank < lastRank || (rank !== lastRank && rank !== index + 1)) return null;
    lastRank = rank;
  }
  const topRows = rankedRows.filter((row) => Number(row.rank) <= 3);
  if (topRows.length < 3) return null;
  const top3 = topRows.length === 3 && topRows.map((row) => clean(row.rank)).join("") === "123" ? topRows : [];
  const entries = new Map((officialEntries?.entries ?? []).map((entry) => [clean(entry.carNo), entry]));
  if (!entries.size || entries.size !== rows.length || rows.some((row) => {
    const entry = entries.get(clean(row.carNo));
    return !entry || clean(row.registrationNo) !== clean(entry.registrationNo) || normalizedName(row.name) !== normalizedName(entry.name);
  })) throw new Error("official result/entry identity conflict");
  const payouts = Object.entries(payoutLabels).flatMap(([key, betType]) =>
    (officialResult.payouts?.[key] ?? []).filter((row) => Number.isFinite(row.payoutYen) && row.payoutYen > 0).map((row) => ({
      betType,
      combination: clean(row.combination),
      payout: `${row.payoutYen}円${row.popularity == null ? "" : ` (${row.popularity})`}`,
      popularity: row.popularity == null ? null : String(row.popularity),
    })));
  const trifectas = payouts.filter((item) => item.betType === "3連単");
  const validTrifectas = new Set();
  const visit = (order, remaining) => {
    if (order.length === 3) {
      validTrifectas.add(order.join("-"));
      return;
    }
    const nextRank = Math.min(...remaining.map((row) => Number(row.rank)));
    for (const row of remaining.filter((item) => Number(item.rank) === nextRank)) {
      visit([...order, clean(row.carNo)], remaining.filter((item) => item !== row));
    }
  };
  visit([], topRows);
  const exactas = payouts.filter((item) => item.betType === "2車単");
  const validExactas = new Set([...validTrifectas].map((item) => item.split("-").slice(0, 2).join("-")));
  if (trifectas.some((item) => !validTrifectas.has(item.combination)) ||
      exactas.some((item) => !validExactas.has(item.combination)) ||
      new Set(trifectas.map((item) => item.combination)).size !== trifectas.length ||
      new Set(exactas.map((item) => item.combination)).size !== exactas.length) return null;
  const reviewSettlementEligible = top3.length === 3 && trifectas.length === 1 &&
    trifectas[0].combination === top3.map((row) => clean(row.carNo)).join("-");
  const finishOrder = rows.map((row) => ({
    rank: clean(row.rank), carNo: clean(row.carNo), name: clean(row.name), registrationNo: clean(row.registrationNo),
    agari: clean(row.agari), gap: clean(row.gap), kimarite: clean(row.kimarite),
    mark: clean(row.mark), status: clean(row.status),
  }));
  const resultTop3 = top3.map((row) => ({
    place: clean(row.rank), carNo: clean(row.carNo), name: clean(row.name),
    margin: clean(row.gap), agari: clean(row.agari), kimarite: clean(row.kimarite),
    sMark: clean(row.mark).includes("S"), hMark: clean(row.mark).includes("H"), bMark: clean(row.mark).includes("B"),
  }));
  const byType = (betType) => payouts.filter((item) => item.betType === betType);
  return {
    resultStatus: "confirmed",
    officialResultConflict: officialResult.officialResultConflict,
    resultNote: reviewSettlementEligible ? undefined : "公式結果あり・購入照合保留",
    officialResultSource: "KEIRIN.JP", sourceName: "KEIRIN.JP", sourceType: "OFFICIAL", sourceFetchedAt,
    resultTop3,
    payouts,
    result: {
      status: "confirmed", finishOrder,
      reviewSettlementEligible,
      kimarite: clean(officialResult.kimarite), secondKimarite: clean(officialResult.secondKimarite),
      sLeaderCarNo: clean(officialResult.sLeaderCarNo), hLeaderCarNo: clean(officialResult.hLeaderCarNo), bLeaderCarNo: clean(officialResult.bLeaderCarNo),
      payout2tan: exactas.length === 1 ? exactas[0] : null, payout2fuku: byType("2車複"),
      payout3tan: trifectas.length === 1 ? trifectas[0] : null, payout3fuku: byType("3連複")[0] ?? null,
      payoutWide: byType("ワイド"), finalizedAt: clean(officialResult.lastUpdateTime),
      weatherActual: officialResult.weatherActual ? {
        weather: clean(officialResult.weatherActual.condition),
        windSpeed: officialResult.weatherActual.windSpeedMps == null ? undefined : String(officialResult.weatherActual.windSpeedMps),
        source: "KEIRIN.JP", fetchedAt: sourceFetchedAt,
      } : undefined,
      officialResultSource: "KEIRIN.JP", sourceName: "KEIRIN.JP", sourceType: "OFFICIAL", sourceFetchedAt,
    },
  };
}


// Current review recovery uses the same identity/rank/payout converter as the producer.
// A previously misclassified partial row is display-only until the producer reclassifies it.
export function attachOfficialReviewResults(feed, official) {
  if (!feed || official?.date !== feed.date || official.source?.provider !== "KEIRIN.JP" ||
      !Array.isArray(official.venues) || !Number.isFinite(Date.parse(official.source?.fetchCompletedAt))) return feed;
  const venueName = value => normalizedName(value).replace(/競輪場$/u, "");
  return {...feed, venues:feed.venues.map(venue=>{
    const matches=official.venues.filter(v=>v.date===feed.date && String(v.venueCode)===String(venue.venueCode) && venueName(v.venueName)===venueName(venue.venue));
    if(matches.length!==1)return venue;
    return {...venue,races:venue.races.map(race=>{
      if(isOfficialResultOnHold(race)||race.result?.status==="confirmed"||race.resultStatus==="confirmed"||race.raceOperationStatus==="cancelled")return race;
      const candidates=(matches[0].races??[]).filter(r=>r.raceNumber===race.raceNo);
      if(candidates.length!==1)return race;
      const raw=candidates[0];
      if(isOfficialResultOnHold(raw)||raw.officialPublicationState?.kind==="cancelled")return race;
      const repairable=raw.resultStatus==="partial"&&raw.raceEnded===true&&raw.resultVisible===true&&raw.resultCode===0
        && Array.isArray(raw.quality?.warnings)&&raw.quality.warnings.length===1&&raw.quality.warnings[0]==="finisher status unresolved"
        && (raw.finishOrder??[]).some(row=>!row.rank&&["事故棄権","故障棄権"].includes(clean(row.status)));
      if(raw.resultStatus!=="confirmed"&&!repairable)return race;
      try{
        const rows=raw.finishOrder??[];
        if(!Array.isArray(race.riders)||race.riders.length!==rows.length||rows.some(row=>!/^\d{6}$/.test(clean(row.registrationNo))))return race;
        const converted=officialResultToTodayRace(repairable?{...raw,resultStatus:"confirmed"}:raw,{entries:race.riders},official.source.fetchCompletedAt);
        if(!converted||converted.resultStatus!=="confirmed")return race;
        const result={...race,...converted,officialResultDisplayOnly:repairable,officialResultListUrl:official.source.listUrl};
        return repairable?{...result,resultStatus:"pending",resultNote:"公式着順・払戻掲載済み／元取得分類partial・精算保留",
          result:{...converted.result,status:"pending",reviewSettlementEligible:false}}:result;
      }catch{return race;}
    })};
  })};
}

// Review material only: keep both independently identity-checked official observations
// under a separate property. Never reintroduce them to race.result or settlement.
export function attachReviewConflictMaterial(feed, official) {
  if (!feed || feed.date!==official?.date || official.source?.provider!=="KEIRIN.JP" ||
      !Number.isFinite(Date.parse(official.source?.fetchCompletedAt)) || !Array.isArray(official.venues)) return feed;
  const venueName=value=>normalizedName(value).replace(/競輪場$/u,"");
  return {...feed,venues:feed.venues.map(venue=>{
    const matches=official.venues.filter(v=>v.date===feed.date&&String(v.venueCode)===String(venue.venueCode)&&venueName(v.venueName)===venueName(venue.venue));
    if(matches.length!==1)return venue;
    return {...venue,races:venue.races.map(race=>{
      if(!isOfficialResultOnHold(race))return race;
      const sources=matches[0].races.filter(r=>r.raceNumber===race.raceNo);
      if(sources.length!==1)return race;
      const marker=sources[0].officialResultConflict;
      if(!marker||marker.status!=="unresolved"||marker.schemaVersion!==1||marker.conflictId!==race.officialResultConflict?.conflictId||
        marker.raceId!==feed.date+":"+String(venue.venueCode)+":"+race.raceNo)return race;
      try {
        const convert=(raw)=>{
          if(raw?.raceNumber!==race.raceNo||raw.resultStatus!=="confirmed"||raw.raceEnded!==true||raw.resultVisible!==true||raw.resultCode!==0||
            !Array.isArray(raw.finishOrder)||raw.finishOrder.some(row=>!/^\d{6}$/.test(clean(row.registrationNo))))return null;
          const converted=officialResultToTodayRace(raw,{entries:race.riders},official.source.fetchCompletedAt);
          if(!converted?.result?.finishOrder?.length)return null;
          return {raceNo:race.raceNo,riders:race.riders,...converted,officialResultListUrl:official.source.listUrl,
            result:{...converted.result,reviewSettlementEligible:false},rawPayouts:raw.payouts,officialUpdatedAt:raw.lastUpdateTime};
        };
        const previous=convert(marker.previous),candidate=convert(marker.candidate);
        if(!previous||!candidate)return race;
        return {...race,reviewConflictMaterial:{conflictId:marker.conflictId,changedFields:marker.changedFields,
          firstDetectedAt:marker.firstDetectedAt,lastObservedAt:marker.lastObservedAt,evidenceSha256:marker.evidenceSha256,
          previous,candidate}};
      }catch{return race;}
    })};
  })};
}
