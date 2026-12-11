import { parseNumericComparison, NUMERIC_PROMPT } from "./numericPrediction.ts";

export type KeirinPredictionGrade = "A" | "B" | "C";
export type KeirinPurchaseDecision = "BUY" | "VALUE_BUY" | "SKIP" | "HOLD" | "HOLD_DB_ACCESS";

export type KeirinPredictionHoldStatus = "HOLD" | "HOLD_DB_ACCESS";
export const isKeirinPredictionHold = (value: unknown): value is KeirinPredictionHoldStatus =>
  value === "HOLD" || value === "HOLD_DB_ACCESS";
export type KeirinCanonicalTicketSection = "purchase" | "shadow";

export type KeirinCanonicalTicket = {
  displayIndex: string;
  structuredIndex: string;
  betType: "3連単" | "2車単";
  combination: string;
  role: string;
  section: KeirinCanonicalTicketSection;
};

export type KeirinCanonicalPredictionBlock = {
  isCanonical: boolean;
  isValid: boolean;
  date?: string;
  venue?: string;
  headerRaceNumber?: number;
  metadataRaceNumber?: number;
  raceSelectGrade?: KeirinPredictionGrade;
  purchaseDecision?: KeirinPurchaseDecision;
  holdStatus?: KeirinPredictionHoldStatus;
  purchasePoints?: number;
  investmentYen?: number;
  purchaseTickets: KeirinCanonicalTicket[];
  shadowTickets: KeirinCanonicalTicket[];
  errors: string[];
};

const REQUIRED_SECTION_HEADERS = ["出走表", "並び", "展開", "買い目", "影目", "設計メモ"] as const;

const normalizeText = (value: unknown) => String(value ?? "")
  .replace(/\r\n/g, "\n")
  .normalize("NFKC");

const parseIntegerField = (text: string, field: string) => {
  const match = text.match(new RegExp(`^${field}\\s*:\\s*([\\d,]+)\\s*$`, "imu"));
  if (!match) return undefined;
  const value = Number(match[1].replaceAll(",", ""));
  return Number.isInteger(value) && value >= 0 ? value : undefined;
};

const getSectionBounds = (lines: string[], header: string) => {
  const start = lines.findIndex((line) => line === `【${header}】`);
  if (start < 0) return null;
  const end = lines.findIndex((line, index) => index > start && /^【[^】]+】$/u.test(line));
  return { start, end: end < 0 ? lines.length : end };
};

const readSingleField = (lines: string[], field: string) => {
  const pattern = new RegExp(`^${field}[ \\t]*:[ \\t]*(.*)$`, "iu");
  const values = lines.flatMap((line) => {
    const match = line.match(pattern);
    return match ? [match[1].toUpperCase()] : [];
  });
  return values.length === 1 ? values[0] : undefined;
};

function readV11HoldStatus(lines: string[]): KeirinPredictionHoldStatus | undefined {
  const entries = getSectionBounds(lines, "出走表");
  const memo = getSectionBounds(lines, "設計メモ");
  if (!entries || !memo || entries.start >= memo.start
    || lines.filter((line) => line === "【設計メモ】").length !== 1) return;
  const preamble = lines.slice(0, entries.start);
  const planFields = { raceSelectGrade: "C", purchaseDecision: "SKIP", purchasePoints: "0", investmentYen: "0" };
  if (!Object.entries(planFields).every(([field, expected]) =>
    readSingleField(preamble, field) === expected && readSingleField(lines, field) === expected)) return;

  const notes = lines.slice(memo.start + 1, memo.end);
  if (readSingleField(notes, "DB_ACCESS") === "HOLD_DB_ACCESS") return "HOLD_DB_ACCESS";
  if (readSingleField(notes, "predictionStatus") === "HOLD") return "HOLD";
}

export function isKeirinPredictionHeld(
  value: unknown,
  plan?: { purchaseDecision?: unknown; holdStatus?: unknown },
) {
  if (isKeirinPredictionHold(plan?.purchaseDecision)
    || (plan?.purchaseDecision === "SKIP" && isKeirinPredictionHold(plan.holdStatus))) return true;
  const text = normalizeText(value);
  if (/^purchaseDecision[ \t]*:[ \t]*HOLD(?:_DB_ACCESS)?[ \t]*$/imu.test(text)) return true;
  return readV11HoldStatus(text.split("\n").map((line) => line.trim())) !== undefined;
}

const parseTicketSection = (
  lines: string[],
  section: KeirinCanonicalTicketSection,
  errors: string[],
) => {
  const header = section === "purchase" ? "買い目" : "影目";
  const bounds = getSectionBounds(lines, header);
  if (!bounds) return [];
  const rows = lines.slice(bounds.start + 1, bounds.end).filter(Boolean);
  const tickets: KeirinCanonicalTicket[] = [];
  const seen = new Set<string>();

  rows.forEach((line) => {
    if (line === "なし") return;
    const match = line.match(/^(\d{2})\s*\|\s*(3連単|2車単)\s*\|\s*([1-9](?:-[1-9]){1,2})\s*\|\s*(\S(?:.*\S)?)$/u);
    if (!match) {
      errors.push(`${section}-ticket-format:${line}`);
      return;
    }
    const [, displayIndex, rawBetType, combination, role] = match;
    const betType = rawBetType as "3連単" | "2車単";
    const parts = combination.split("-");
    const expectedParts = betType === "3連単" ? 3 : 2;
    if (parts.length !== expectedParts || new Set(parts).size !== expectedParts) {
      errors.push(`${section}-ticket-combination:${combination}`);
      return;
    }
    const expectedIndex = String(tickets.length + 1).padStart(2, "0");
    if (displayIndex !== expectedIndex) {
      errors.push(`${section}-ticket-index:expected=${expectedIndex},actual=${displayIndex}`);
    }
    const key = `${betType}:${combination}`;
    if (seen.has(key)) {
      errors.push(`${section}-ticket-duplicate:${key}`);
      return;
    }
    seen.add(key);
    tickets.push({
      displayIndex,
      structuredIndex: `${section === "purchase" ? "P" : "S"}${displayIndex}`,
      betType,
      combination,
      role,
      section,
    });
  });

  return tickets;
};

export function parseKeirinCanonicalPredictionBlock(value: unknown): KeirinCanonicalPredictionBlock {
  const text = normalizeText(value).trim();
  const lines = text.split("\n").map((line) => line.trim());
  const hasCanonicalHeader = lines.some((line) => /^【\d{4}-\d{2}-\d{2}\s+.+\s+\d{1,2}R】$/u.test(line));
  const isCanonical = hasCanonicalHeader || (
    lines.includes("【出走表】") &&
    lines.includes("【設計メモ】") &&
    /^raceSelectGrade\s*:/imu.test(text)
  );
  const errors: string[] = [];

  const headerMatch = lines.find((line) => /^【\d{4}-\d{2}-\d{2}\s+.+\s+\d{1,2}R】$/u.test(line))
    ?.match(/^【(\d{4}-\d{2}-\d{2})\s+(.+?)\s+(\d{1,2})R】$/u);
  const date = text.match(/^date\s*:\s*(\d{4}-\d{2}-\d{2})\s*$/imu)?.[1];
  const venue = text.match(/^venue\s*:\s*(.+?)\s*$/imu)?.[1]?.trim();
  const metadataRaceNumber = Number(text.match(/^race\s*:\s*(\d{1,2})R\s*$/imu)?.[1]);
  const grade = text.match(/^raceSelectGrade\s*:\s*(A|B|C)\s*$/imu)?.[1]?.toUpperCase() as KeirinPredictionGrade | undefined;
  const decision = text.match(/^purchaseDecision[ \t]*:[ \t]*(BUY|VALUE_BUY|SKIP|HOLD|HOLD_DB_ACCESS)[ \t]*$/imu)?.[1]?.toUpperCase() as KeirinPurchaseDecision | undefined;
  const purchasePoints = parseIntegerField(text, "purchasePoints");
  const investmentYen = parseIntegerField(text, "investmentYen");
  const headerRaceNumber = Number(headerMatch?.[3]);

  if (isCanonical) {
    if (!headerMatch) errors.push("header-missing-or-invalid");
    if (!date) errors.push("date-missing-or-invalid");
    if (!venue) errors.push("venue-missing");
    if (!Number.isInteger(metadataRaceNumber) || metadataRaceNumber <= 0) errors.push("race-missing-or-invalid");
    if (!grade && !isKeirinPredictionHold(decision)) errors.push("raceSelectGrade-missing-or-invalid");
    if (!decision) errors.push("purchaseDecision-missing-or-invalid");
    if (purchasePoints === undefined) errors.push("purchasePoints-missing-or-invalid");
    if (investmentYen === undefined) errors.push("investmentYen-missing-or-invalid");
    if (headerMatch && date && headerMatch[1] !== date) errors.push("header-date-mismatch");
    if (headerMatch && venue && headerMatch[2] !== venue) errors.push("header-venue-mismatch");
    if (headerMatch && Number.isInteger(metadataRaceNumber) && headerRaceNumber !== metadataRaceNumber) errors.push("header-race-mismatch");

    let previousIndex = -1;
    REQUIRED_SECTION_HEADERS.forEach((header) => {
      const index = lines.findIndex((line) => line === `【${header}】`);
      if (index < 0) errors.push(`section-missing:${header}`);
      if (index >= 0 && index <= previousIndex) errors.push(`section-order:${header}`);
      if (index >= 0) previousIndex = index;
    });
  }

  const purchaseTickets = parseTicketSection(lines, "purchase", errors);
  const shadowTickets = parseTicketSection(lines, "shadow", errors);
  const purchaseKeys = new Set(purchaseTickets.map((ticket) => `${ticket.betType}:${ticket.combination}`));
  shadowTickets.forEach((ticket) => {
    const key = `${ticket.betType}:${ticket.combination}`;
    if (purchaseKeys.has(key)) errors.push(`purchase-shadow-overlap:${key}`);
  });

  if (decision === "SKIP" || isKeirinPredictionHold(decision)) {
    if (decision === "SKIP" && grade !== "C") errors.push("skip-grade-mismatch");
    if (purchasePoints !== 0) errors.push("skip-purchase-points");
    if (investmentYen !== 0) errors.push("skip-investment-yen");
    if (purchaseTickets.length > 0) errors.push("skip-has-purchase-tickets");
  } else if (decision === "BUY" || decision === "VALUE_BUY") {
    if (grade === "C") errors.push("buy-grade-mismatch");
    if (purchasePoints !== purchaseTickets.length) errors.push("purchase-ticket-count-mismatch");
    if (investmentYen !== purchaseTickets.length * 100) errors.push("investment-ticket-count-mismatch");
    if (decision === "BUY" && (purchaseTickets.length < 8 || purchaseTickets.length > 10)) errors.push("buy-points-out-of-range");
    if (decision === "VALUE_BUY" && (purchaseTickets.length < 10 || purchaseTickets.length > 14)) errors.push("value-buy-points-out-of-range");
  }

  return {
    isCanonical,
    isValid: isCanonical && errors.length === 0,
    date,
    venue,
    headerRaceNumber: Number.isInteger(headerRaceNumber) ? headerRaceNumber : undefined,
    metadataRaceNumber: Number.isInteger(metadataRaceNumber) ? metadataRaceNumber : undefined,
    raceSelectGrade: grade,
    purchaseDecision: decision,
    holdStatus: isKeirinPredictionHold(decision) ? decision : readV11HoldStatus(lines),
    purchasePoints,
    investmentYen,
    purchaseTickets,
    shadowTickets,
    errors,
  };
}

// New writes require a complete standalone block; old saved originals are not migrated.
export function validateKeirinPredictionSave(
  value: string,
  target: { date: string; venue: string; raceNumber: number },
) {
  const text = normalizeText(value).trim().replace(/^```(?:text)?[ \t]*\n([\s\S]*)\n```$/u, "$1");
  const lines = text.split("\n").map(line => line.trim());
  const parsed = parseKeirinCanonicalPredictionBlock(text);
  const errors = [...parsed.errors];
  const headers = lines.filter(line => /^【\d{4}-\d{2}-\d{2}\s+.+\s+\d{1,2}R】$/u.test(line));
  if (headers.length !== 1 || lines[0] !== headers[0]) errors.push("single-race-header-required");
  const metadata = lines.slice(1, lines.indexOf("【出走表】"));
  for (const field of ["date", "venue", "race", "purchaseDecision", "purchasePoints", "investmentYen"]) {
    const pattern = new RegExp(`^${field}[ \\t]*:`, "iu");
    if (metadata.filter(line => pattern.test(line)).length !== 1
      || lines.filter(line => pattern.test(line)).length !== 1) errors.push(`single-metadata-required:${field}`);
  }
  const gradeFields = metadata.filter(line => /^raceSelectGrade[ \t]*:/iu.test(line));
  if (gradeFields.length > 1 || (!isKeirinPredictionHold(parsed.purchaseDecision) && gradeFields.length !== 1)) {
    errors.push("single-raceSelectGrade-required");
  }
  // v1.2 §10-A / P22a,d: strict new-write contract, without changing legacy reads.
  const isV12Write = lines.some(line => /^(?:projectRuleVersion[ \t]*:[ \t]*v1\.[23]\b|analysisStatus[ \t]*:|analysisTimeClass[ \t]*:|evaluationEligibility[ \t]*:|analysisGrade[ \t]*:)/iu.test(line));
  if (isV12Write) {
    if (gradeFields.length !== 1 || lines.filter(line => /^raceSelectGrade[ \t]*:/iu.test(line)).length !== 1) {
      errors.push("v12-single-raceSelectGrade-required");
    }
    const fixedKeys = ["date", "venue", "race", "raceselectgrade", "purchasedecision", "purchasepoints", "investmentyen"];
    const orderedKeys = metadata.flatMap(line => {
      const key = line.match(/^([a-zA-Z]+)[ \t]*:/u)?.[1].toLowerCase();
      return key && fixedKeys.includes(key) ? [key] : [];
    });
    if (orderedKeys.join("|") !== fixedKeys.join("|")) errors.push("v12-fixed-metadata-order");
    const allowedHeadings = new Set<string>([...REQUIRED_SECTION_HEADERS.map(header => `【${header}】`), headers[0] ?? ""]);
    if (lines.some(line => /^【[^】]+】$/u.test(line) && !allowedHeadings.has(line))) {
      errors.push("v12-unexpected-standalone-heading");
    }
  }
  for (const header of REQUIRED_SECTION_HEADERS) {
    if (lines.filter(line => line === `【${header}】`).length !== 1) errors.push(`single-section-required:${header}`);
  }
  if (lines.some(line => /^```|^(?:【?買い目|【?影目|【?影買い目)/u.test(line)
    && line !== "【買い目】" && line !== "【影目】")) errors.push("unexpected-ticket-heading");
  if (parsed.date !== target.date || parsed.venue !== target.venue.normalize("NFKC").trim()
    || parsed.metadataRaceNumber !== target.raceNumber) errors.push("selected-race-mismatch");
  if ((parsed.purchaseDecision === "BUY" && parsed.raceSelectGrade !== "A")
    || (parsed.purchaseDecision === "VALUE_BUY" && parsed.raceSelectGrade !== "B")) errors.push("purchase-grade-mismatch");
  if (parsed.purchaseTickets.some(ticket => /^影/u.test(ticket.role))) errors.push("shadow-role-in-purchase");
  for (const section of ["買い目", "影目"]) {
    const bounds = getSectionBounds(lines, section);
    const rows = bounds ? lines.slice(bounds.start + 1, bounds.end).filter(Boolean) : [];
    if (!rows.length || (rows.includes("なし") && rows.length !== 1)) errors.push(`ambiguous-ticket-section:${section}`);
    const nextHeading = section === "買い目" ? "【影目】" : "【設計メモ】";
    if (!bounds || lines[bounds.end] !== nextHeading) errors.push(`unexpected-section-boundary:${section}`);
  }
  if (parsed.holdStatus && parsed.shadowTickets.length) errors.push("hold-has-shadow-tickets");
  errors.push(...parseNumericComparison(text).errors);
  return { ...parsed, isValid: parsed.isValid && errors.length === 0, errors };
}

export function buildKeirinPredictionOutputFormatContract(input: {
  date: string;
  venue: string;
  targetRaceNumbers: number[];
}) {
  const races = [...new Set(input.targetRaceNumbers.filter(Number.isFinite))].sort((a, b) => a - b);
  const raceList = races.map((raceNo) => `${raceNo}R`).join(", ");
  return [
    "====================",
    "【予想出力フォーマット契約 / COPY RANGE】",
    `対象日: ${input.date}`,
    `対象会場: ${input.venue}`,
    `必須対象R: ${raceList || "なし"}`,
    "",
    "- 対象Rを1Rずつ完全独立した ```text コードブロックで出力する。複数Rを同じコードブロックへまとめない。",
    "- 必須対象Rをすべて1回ずつ出力する。R抜け、R重複、指定外R、『以下同様』、省略は禁止。",
    "- 各ブロックの見出しと race は一致させ、日付・会場を全Rで保持する。",
    "- 各ブロックは次の順序・表記を厳守する。",
    "",
    "```text",
    `【${input.date} ${input.venue} nR】`,
    `date: ${input.date}`,
    `venue: ${input.venue}`,
    "race: nR",
    "raceSelectGrade: A | B | C",
    "purchaseDecision: BUY | VALUE_BUY | SKIP",
    "purchasePoints: 整数",
    "investmentYen: 整数",
    "",
    "【出走表】",
    "【並び】",
    "【展開】",
    "【買い目】",
    "01 | 3連単 | 1-2-3 | 厚め",
    "02 | 3連単 | 1-3-2 | 本線",
    "",
    "【影目】",
    "01 | 3連単 | 4-1-2 | 影",
    "",
    "【設計メモ】",
    "```",
    "",
    "- 購入予定と影候補はそれぞれ01から連番。betTypeは原則3連単、既存互換が必要な場合のみ2車単。購入予定は実投票の証拠ではない。",
    "- combinationは半角数字と半角ハイフンのみ。同一section内および実購入/影目間で同一組合せを重複させない。",
    "- A/HITはBUY・8〜10点、B/VALUEはVALUE_BUY・10〜14点、C/SKIPは0点。18点固定購入は禁止。",
    "- investmentYen=purchasePoints×100。purchasePointsは【買い目】の行数と一致させ、影目を含めない。",
    "- C/SKIPは次を厳守する。通常の事前C/SKIPのみ適格な影候補を通常形式で出してよい。正式HOLDは両券面欄なし・candidateCount: 0。",
    "  purchaseDecision: SKIP",
    "  purchasePoints: 0",
    "  investmentYen: 0",
    "  【買い目】",
    "  なし",
    "- 見出しは【出走表】【並び】【展開】【買い目】【影目】【設計メモ】の順序・名称を変えない。",
    "- WEB改善 STEP1：締切・発走・結果確定を理由に分析を中止しない。Cの参考本線・欠損時・締切後／発走後／結果確定後の参考分析は展開または設計メモ内の■参考分析（購入・正式成績対象外）へ文章で記録。締切後・発走後・結果公開後（終了状態のみ確認を含む）でも、結果内容未参照かつ適格な事前資料に裏付けられる場合は【展開】の■参考分析（購入・正式成績対象外）内に参考本線候補: と参考別展開候補: の2行を設け、順序付き3車組を読点区切りで明示し、根拠も記録する。実際の着順・成立組・払戻等を知った場合は新規参考組番も生成しない。終了状態だけの確認は結果既知ではない。根拠不足は判定不能。4列券面行にせず、purchasePoints・investmentYen・candidateCount・shadowPointsに含めない。",
    "- 全体HOLDまたは現行Webで正式HOLDと認識されるRはC/SKIP・0点、両券面欄なし、candidateCount: 0。predictionStatus: HOLDと実際のreasonCodesを保持。DB取得失敗はDB_ACCESS: HOLD_DB_ACCESSを隠さない。事後参考はevaluationEligibility: REFERENCE_ONLY、predictionStatus: HOLD、purchaseFinalizedAt: null、analysisTimeClass: PRE_START（締切後未発走確認時） / POST_START_REFERENCE / RESULT_KNOWN / TIME_UNKNOWNの該当値。結果公開済み・raceEnded・finished・cache: reused finalized race等の終了状態だけではRESULT_KNOWNとせず、結果内容未参照ならPOST_START_REFERENCEとする。結果を知っている場合は明記し、対象R結果・払戻・確定オッズ・事後更新情報を根拠にしない。適格な事前資料で裏付けられない具体的候補は判定不能とする。結果既知・重大矛盾・中止では新規参考組番を作らない。",
    "- 冒頭の単Rヘッダーと固定7キー、6見出しは各1回。追加小見出しは■を使用。正式見出し以外の行頭を買い目・影目・影買い目（【付きも含む）にしない。本文内コードフェンス禁止。",
    "- 参考分析で既存の正式事前原本を上書きしない。判定・保存で正式原本とは独立したブラウザ内の参考保管欄へ保存。TXT出力は手動のみ。参考候補は非購入・正式集計対象外。",
    NUMERIC_PROMPT,
    "====================",
  ].join("\n");
}
