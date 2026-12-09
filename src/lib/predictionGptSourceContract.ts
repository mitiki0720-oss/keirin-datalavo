export type PredictionGptSourceType =
  | "official"
  | "user-entered-from-official"
  | "unknown";

type PredictionGptFeedLike = {
  generatedAt?: unknown;
  sourceName?: unknown;
  sourceFetchedAt?: unknown;
  sourceType?: unknown;
};

type PredictionGptVenueLike = {
  venue?: unknown;
  sourceName?: unknown;
  sourceFetchedAt?: unknown;
  sourceType?: unknown;
  venueOperationSource?: unknown;
  venueOperationUpdatedAt?: unknown;
};

type PredictionGptRaceLike = {
  raceNo?: unknown;
  sourceName?: unknown;
  sourceFetchedAt?: unknown;
  sourceType?: unknown;
  raceOperationSource?: unknown;
  raceOperationUpdatedAt?: unknown;
};

type PredictionGptRiderLike = {
  carNo?: unknown;
  name?: unknown;
  fullName?: unknown;
  registrationNo?: unknown;
  registration?: unknown;
  registrationNumber?: unknown;
  registrationId?: unknown;
  registrationNoSource?: unknown;
  registrationNoStatus?: unknown;
  registrationNoTrustStatus?: unknown;
  registrationNoSourceFetchedAt?: unknown;
  registrationNoSourceUrl?: unknown;
  prefecture?: unknown;
  age?: unknown;
  term?: unknown;
  grade?: unknown;
  className?: unknown;
};

export type PredictionRegistrationNoSource =
  | "entry"
  | "keirin-jp-entries"
  | "KEIRIN.JP:JSJ006"
  | "kurari-ex-rider-exact"
  | "kurari-ex-rider-identity"
  | "material-registered-player-card"
  | "material-player-exact-detail"
  | "none";

export type PredictionRegistrationNoTrustStatus =
  | "explicit-entry-registration"
  | "official-entry-match"
  | "safe-identity-match"
  | "safe-material-match"
  | "unavailable"
  | "ambiguous-blocked"
  | "conflict-blocked";

export type PredictionRegistrationIdentityCandidate = {
  carNo?: unknown;
  registrationNo?: unknown;
  playerName?: unknown;
  prefecture?: unknown;
  term?: unknown;
  className?: unknown;
  source:
    | "kurari-ex-rider-exact"
    | "kurari-ex-rider-identity"
    | "material-registered-player-card"
    | "material-player-exact-detail";
  ambiguous?: boolean;
  sameNameCandidate?: boolean;
  fuzzyMatched?: boolean;
};

const contractValue = (value: unknown) => {
  if (value === null || value === undefined) return "null";
  const normalized = String(value).normalize("NFKC").trim();
  return normalized || "null";
};

const firstContractValue = (...values: unknown[]) => {
  for (const value of values) {
    const normalized = contractValue(value);
    if (normalized !== "null") return normalized;
  }
  return "unknown";
};

// v1.2 §05: only explicit, six-digit string registration fields can establish
// an ID here. Generic player IDs, unsealed historic EX/card candidates and
// name matches cannot establish an official current entry. Keep null on doubt.
export const inspectExplicitPredictionRegistrationNo = (rider: PredictionGptRiderLike) => {
  const fields = [rider.registrationNo, rider.registration, rider.registrationNumber, rider.registrationId];
  const present = fields.filter(value => value !== null && value !== undefined
    && !/^(?:|null|unknown|unavailable|未取得|不明)$/iu.test(String(value).trim()));
  const values = present.filter((value): value is string => typeof value === "string" && /^\d{6}$/u.test(value));
  const distinct = new Set(values);
  if (present.length !== values.length || distinct.size > 1) {
    return { registrationNo: "null", conflict: true };
  }
  return { registrationNo: values[0] ?? "null", conflict: false };
};

export const resolvePredictionRegistrationNo = (
  rider: PredictionGptRiderLike,
  candidates: PredictionRegistrationIdentityCandidate[],
): {
  registrationNo: string;
  source: PredictionRegistrationNoSource;
  status: PredictionRegistrationNoTrustStatus;
} => {
  // Existing candidate shape has no verified date, race identity, source URL
  // or acquisition timestamp. It is not admissible for current ID completion.
  void candidates;
  const explicit = inspectExplicitPredictionRegistrationNo(rider);
  if (explicit.conflict) return { registrationNo: "null", source: "none", status: "conflict-blocked" };
  if (explicit.registrationNo === "null") return { registrationNo: "null", source: "none", status: "unavailable" };
  const explicitSource = contractValue(rider.registrationNoSource);
  const explicitStatus = contractValue(rider.registrationNoStatus ?? rider.registrationNoTrustStatus);
  if (["ambiguous-blocked", "conflict-blocked", "unavailable"].includes(explicitStatus)) {
    return { registrationNo: "null", source: "none", status: explicitStatus as PredictionRegistrationNoTrustStatus };
  }
  // Previous heuristic completion labels are not admissible as current entry IDs.
  if (/^(?:kurari-ex-rider-|material-registered-player-card|material-player-exact-detail)/u.test(explicitSource)
    || ["safe-identity-match", "safe-material-match"].includes(explicitStatus)) {
    return { registrationNo: "null", source: "none", status: "unavailable" };
  }
  // A raw source label does not itself prove that this code visited the source.
  const source = explicitSource === "KEIRIN.JP:JSJ006" ? "KEIRIN.JP:JSJ006"
    : explicitSource === "keirin-jp-entries" ? "keirin-jp-entries" : "entry";
  return {
    registrationNo: explicit.registrationNo,
    source,
    status: source === "keirin-jp-entries" && explicitStatus === "official-entry-match"
      ? "official-entry-match" : "explicit-entry-registration",
  };
};

const explicitNullableValue = (...values: unknown[]) => {
  for (const value of values) {
    const normalized = contractValue(value);
    if (normalized !== "null") return normalized;
  }
  return "null";
};

const normalizeSourceType = (
  explicitSourceType: unknown,
  sourceName: string,
  sourceFetchedAt: string,
): PredictionGptSourceType => {
  const explicit = String(explicitSourceType ?? "").trim().toLowerCase();
  // Missing or unverified metadata must not be promoted by a source-name regex.
  if (sourceName === "unknown" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(sourceFetchedAt)
    || !Number.isFinite(Date.parse(sourceFetchedAt))) return "unknown";
  if (explicit === "official" || explicit === "user-entered-from-official") return explicit;
  return "unknown";
};

export const resolvePredictionGptSourceMetadata = ({
  feed,
  venue,
  race,
}: {
  feed?: PredictionGptFeedLike | null;
  venue?: PredictionGptVenueLike | null;
  race?: PredictionGptRaceLike | null;
}) => {
  // Keep source name, clock and type from the same metadata record.
  // Operation/result source labels do not establish entry-data provenance.
  const selected = [race, venue, feed].find(record => record &&
    [record.sourceName, record.sourceFetchedAt, record.sourceType].some(value => contractValue(value) !== "null"));
  const sourceName = firstContractValue(selected?.sourceName);
  const sourceFetchedAt = firstContractValue(selected?.sourceFetchedAt);
  return { sourceName, sourceFetchedAt,
    sourceType: normalizeSourceType(selected?.sourceType, sourceName, sourceFetchedAt) };
};

export const buildPredictionGptMaterialSourceContract = ({
  date,
  feed,
  venue,
  race,
  riders,
  registrationCandidates = [],
}: {
  date: unknown;
  feed?: PredictionGptFeedLike | null;
  venue: PredictionGptVenueLike;
  race: PredictionGptRaceLike;
  riders: PredictionGptRiderLike[];
  registrationCandidates?: PredictionRegistrationIdentityCandidate[];
}) => {
  const source = resolvePredictionGptSourceMetadata({ feed, venue, race });
  const rows = riders.map((rider) => {
    const registration = resolvePredictionRegistrationNo(rider, registrationCandidates);
    return [
      contractValue(rider.carNo),
      explicitNullableValue(rider.fullName, rider.name),
      registration.registrationNo,
      registration.source,
      registration.status,
      contractValue(rider.prefecture),
      contractValue(rider.age),
      contractValue(rider.term),
      explicitNullableValue(rider.className, rider.grade),
    ].join(" / ");
  });

  return [
    "【EX source contract】",
    `date: ${contractValue(date)}`,
    `venue: ${contractValue(venue.venue)}`,
    `raceNumber: ${contractValue(race.raceNo)}`,
    `sourceName: ${source.sourceName}`,
    `sourceFetchedAt: ${source.sourceFetchedAt}`,
    `sourceType: ${source.sourceType}`,
    "",
    "【出走表】",
    "車番 / 選手名 / 登録番号 / 登録番号source / 登録番号status / 府県 / 年齢 / 期 / 級班",
    ...(rows.length > 0
      ? rows
      : ["null / null / null / none / unavailable / null / null / null / null"]),
    ...riders.flatMap(rider => {
      const registration = resolvePredictionRegistrationNo(rider, registrationCandidates);
      const raw = [rider.registrationNo, rider.registration, rider.registrationNumber, rider.registrationId];
      if (registration.registrationNo === "null" && raw.some(value => contractValue(value) !== "null")) {
        return [`登録番号原文（未確認・使用禁止）: 車番 ${contractValue(rider.carNo)} / ${JSON.stringify(raw)}`];
      }
      if (registration.status === "official-entry-match" && rider.registrationNoSourceFetchedAt && rider.registrationNoSourceUrl) {
        return [`登録番号補足証拠: 車番 ${contractValue(rider.carNo)} / 公式feed取得 ${contractValue(rider.registrationNoSourceFetchedAt)} / 一覧URL ${contractValue(rider.registrationNoSourceUrl)}`];
      }
      return [];
    }),
  ].join("\n");
};
