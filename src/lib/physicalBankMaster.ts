// Current reference snapshot; physical specifications only, not historical statistics or DB replacement.
// Source: KEIRIN.JP bank-record list (2026-04-23; circumference labels) and
// Gamboo/Toyama bank comparison (2025-10-15, Hiroshima revision 2025-12).
// Dimensions from comparison table are secondary-source reference, not all individually verified.
export const BANK_MASTER_CHECKED_DATE = "2026-12-09";
export const BANK_MASTER_LIST_URL = "https://www.keirin.jp/pc/jyolist";
export const BANK_MASTER_CIRCUMFERENCE_URL = "https://www.keirin.jp/pc/dfw/portal/guest/data/bankrecord/bankrecord.html";
export const BANK_MASTER_DIMENSIONS_URL = "https://gamboo.jp/pages/?tid=tohyama_bank_LP";
export const BANK_MASTER_INDOOR_SOURCE = "https://keirin.jp/pc/dfw/portal/guest/campaign/midnight_keirin/what.html";
export const BANK_MASTER_OUTDOOR_REFERENCE = "https://keirin-jinsei.jp/columns/velodromes/keirin-bank-tokuchou/";
export type BankWeatherApplicability = "INDOOR_NA" | "OUTDOOR" | "UNKNOWN";
type BankRow = readonly [string,string,number,number,number,number,number,number];
export const BANK_DIMENSIONS: readonly BankRow[] = [
  ["11","函館",400,51.3,30.61,10.8,9.8,7.8],
  ["12","青森",400,58.9,32.25,10.8,9.8,7.8],
  ["13","いわき平",400,62.7,32.91,10,10,7.3],
  ["21","弥彦",400,63.1,32.41,10.1,9,7.3],
  ["22","前橋",335,46.7,36,9.9,9.9,9.9],
  ["23","取手",400,54.8,31.51,10,10,7.5],
  ["24","宇都宮",500,63.3,25.8,10.3,11.3,8.3],
  ["25","大宮",500,66.7,26.28,10.3,9.3,7.5],
  ["26","西武園",400,47.6,29.45,11,10,7.5],
  ["27","京王閣",400,51.5,32.18,10.3,9,7.5],
  ["28","立川",400,58,31.22,9.7,8.7,7.7],
  ["31","松戸",333,38.2,29.75,11.1,9.6,8.1],
  ["34","川崎",400,58,32.17,10.3,9.3,8.3],
  ["35","平塚",400,54.2,31.48,11,9.3,7.5],
  ["36","小田原",333,36.1,35.57,11.3,9,7.5],
  ["37","伊東",333,46.6,34.69,11,9.3,7.8],
  ["38","静岡",400,56.4,30.72,10.3,9.3,7.5],
  ["42","名古屋",400,58.8,34.03,10.3,9.3,7.3],
  ["43","岐阜",400,59.3,32.25,10.2,9,7.4],
  ["44","大垣",400,56,30.62,10.2,9,7.4],
  ["45","豊橋",400,60.3,33.84,10.3,9.3,7.8],
  ["46","富山",333,43,33.69,10.2,9.2,6.4],
  ["47","松阪",400,61.5,34.42,10.9,9,7.7],
  ["48","四日市",400,62.4,32.25,13.3,11.5,8.5],
  ["51","福井",400,52.8,31.48,10.5,9,7.5],
  ["53","奈良",333,38,33.43,10.8,7.8,7.8],
  ["54","向日町",400,47.3,30.48,10.3,9.3,7.6],
  ["55","和歌山",400,59.9,32.25,11.4,9.3,7.7],
  ["56","岸和田",400,56.7,30.93,10.2,10.1,7.3],
  ["61","玉野",400,47.9,30.63,10.3,9.3,7.5],
  ["62","広島",400,57.9,32.53,10.5,8.5,7.3],
  ["63","防府",333,42.5,34.69,10.2,9.1,7.4],
  ["71","高松",400,54.8,33.26,11,9,8],
  ["73","小松島",400,55.5,29.77,10.3,9.3,8.3],
  ["74","高知",500,52,24.5,11.3,10.8,7.8],
  ["75","松山",400,58.6,34.03,10.3,9.3,7.3],
  ["81","小倉",400,56.9,34.03,11,10,8],
  ["83","久留米",400,50.7,31.48,11,10,9],
  ["84","武雄",400,64.4,32.01,9.7,8.7,7.4],
  ["85","佐世保",400,40.2,31.48,10,9,7.5],
  ["86","別府",400,59.9,33.69,10,9,8],
  ["87","熊本",400,60.3,34.26,10,9,8],
];
const venueDetails: Record<string,{url:string; note:string; exactCant?:string}> = {
  "22": {url:"https://www.maebashi-keirin.jp/access/maebashi/",note:"ドーム施設。335mを333mに丸めない。"},
  "81": {url:"https://www.kokurakeirin.com/bank-taiken/",note:"全天候型屋内バンク。"},
  "63": {url:"https://www.hofukeirin.jp/bank_introduction/",note:"公式で周長333m・みなし直線42.5m・最大カントを確認。",exactCant:"34°41′09″"},
  "47": {url:"https://matsusaka-keirin.jp/facility_top/bankdata/",note:"公式検索結果でみなし直線61.5mを確認。"},
  "24": {url:"https://ftp.utsunomiya-keirin.jp/bank_data/index.html",note:"公式検索結果で現みなし直線63.3mを確認。"},
  "75": {url:"https://www.matsuyamakeirin.jp/facility/bank.html",note:"公式で周長・みなし直線・カント・幅員を確認。2026年改修前後の成績を無条件に同一視しない。",exactCant:"34°1′48″"},
  "62": {url:"https://ucp-hiroshima.com/news/2",note:"2025-11-28新バンク竣工。比較表は2025-12カント改訂済。旧走路の成績を無条件に混ぜない。"},
  "87": {url:"https://www.keirin.jp/pc/dfw/portal/guest/data/bankrecord/bankrecord.html",note:"現行400m。旧500mの観測は別扱い。"},
};
const normalize = (value?:string|null) => {
  const n = (value ?? "").normalize("NFKC").replace(/競輪場|競輪/g,"").replace(/\s/g,"").toLowerCase();
  return ["伊東温泉","ito","ito-onsen","itoonsen"].includes(n) ? "伊東" : ["京都向日町","京都向日"].includes(n) ? "向日町" : n;
};
export function resolvePhysicalBank(venue: {venue:string;venueCode?:string;title?:string;note?:string;races?:readonly {title?:string}[]}, date?:string) {
  const code = String(venue.venueCode ?? "").trim();
  const name = normalize(venue.venue);
  const row = BANK_DIMENSIONS.find(r => r[0] === code);
  const result = (reason:string) => ({row:null, weatherApplicability:"UNKNOWN" as BankWeatherApplicability, reason, detail:undefined as typeof venueDetails[string]|undefined});
  const parsedDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date + "T00:00:00Z") : NaN;
  if (!date || !Number.isFinite(parsedDate) || new Date(parsedDate).toISOString().slice(0,10) !== date || date < BANK_MASTER_CHECKED_DATE) return result("MASTER_NOT_HISTORICALLY_VERIFIED");
  if (code === "54" || name === "向日町") return result("REDEVELOPMENT_OR_TRANSFER_HOST_UNVERIFIED");
  if (code === "32" && name === "千葉") return {...result("PIST6_SEPARATE_FORMAT"),weatherApplicability:"INDOOR_NA" as BankWeatherApplicability};
  if (!row || normalize(row[1]) !== name) return result("VENUE_CODE_NAME_UNVERIFIED");
  // Detect explicit other-host markers; do not guess the host or silently swap race identity.
  const eventText = [venue.title, venue.note, ...(venue.races ?? []).map(r=>r.title)].filter(Boolean).join(" ").normalize("NFKC");
  const otherHost = BANK_DIMENSIONS.some(r=>r[0]!==code && new RegExp("(?:in|ｉｎ)\\s*"+r[1]+"|"+r[1]+"競輪場(?:にて|で)開催","iu").test(eventText));
  if (otherHost) return result("TRANSFER_HOST_UNVERIFIED");
  return {row,weatherApplicability:(code==="22"||code==="81"?"INDOOR_NA":"OUTDOOR") as BankWeatherApplicability,reason:"CURRENT_REFERENCE",detail:venueDetails[code]};
}
export function buildPhysicalBankLines(venue:Parameters<typeof resolvePhysicalBank>[0],date?:string) {
  const b=resolvePhysicalBank(venue,date);
  const rows = [
    "[C. バンク基本仕様]",
    "weatherApplicability: "+b.weatherApplicability,
    "バンクマスター確認日: "+BANK_MASTER_CHECKED_DATE+"（現行参照・過去時点の証明ではない）",
    "会場照合: "+b.reason,
  ];
  if (!b.row) {
    if(b.reason==="PIST6_SEPARATE_FORMAT") rows.push("- 千葉: 屋内250m・PIST6別形式。通常競輪のバンク成績・ルールを流用しない。","- source: https://www.keirin.jp/pc/dfw/portal/guest/column/tokusyu/tokusyu/20211013_3.html","- 屋内source: https://maruchiba.jp/spot/detail_10109.html");
    else rows.push("- 周長: 未確認","- みなし直線: 未確認","- 最大カント: 未確認","- 実開催場・対象日時の公式情報を再確認。確認不能なら該当補正のみ保留。");
    if(b.reason==="REDEVELOPMENT_OR_TRANSFER_HOST_UNVERIFIED") rows.push("- source: https://kyoto-mukomachikeirin.com/68793/ / https://www.pref.kyoto.jp/keirin/");
    return rows;
  }
  const [code,name,length,straight,cant,home,back,center]=b.row;
  rows.push("- 会場: "+name+" / "+code,"- 周長: "+length+" m（KEIRIN.JP表記）","- みなし直線: "+straight+" m","- 最大カント: "+cant.toFixed(2)+"°（比較表・小数2桁）","- 幅員: ホーム "+home+" m / バック "+back+" m / センター "+center+" m","- 直線部カント: 未確認","- 周長source: "+BANK_MASTER_CIRCUMFERENCE_URL,"- 寸法source: "+BANK_MASTER_DIMENSIONS_URL+"（二次資料・一部公式照合、2025-12改訂記載）","- 屋内外source: "+BANK_MASTER_INDOOR_SOURCE+" / "+BANK_MASTER_OUTDOOR_REFERENCE);
  if(b.detail) rows.push("- 個別公式確認先: "+b.detail.url,"- 注意: "+b.detail.note,...(b.detail.exactCant?["- 公式最大カント原表記: "+b.detail.exactCant]:[]));
  rows.push("- ホーム／バック方位: 未確認。風向から向かい風・追い風を推定しない。","- 改修・借上げ・日付の矛盾時は公式で再確認。現行寸法を過去の観測へ遡及適用しない。確認日より後の開催も最新の実開催場・仕様を確認する。");
  return rows;
}
