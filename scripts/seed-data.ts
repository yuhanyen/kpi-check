/** 模擬資料的共用部分：固定種子的亂數、模擬人員與工作內容池。seed.ts 與 seed-topup.ts 共用。 */
import { Role } from "@/lib/auth/roles";

// ───── 固定種子的亂數 ─────

let seed = 20261202;
export function rnd(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const chance = (p: number) => rnd() < p;
export const pick = <T>(items: readonly T[]): T => items[Math.floor(rnd() * items.length)];

// ───── 人員 ─────

export type Kind = "strong" | "normal" | "vague" | "short";
/** fill＝填報率；mix＝四種內容品質的比重；repeat＝照抄前一天內容的機率 */
export type Profile = { fill: number; mix: [number, number, number, number]; repeat?: number };

export type Person = { key: string; name: string; email: string; unit: string; title: string; roles: Role[]; profile?: Profile; disabled?: boolean };

export const PEOPLE: Person[] = [
  { key: "admin", name: "陳怡君", email: "admin@example.com", unit: "秘書室", title: "系統管理師", roles: [Role.admin] },
  { key: "m1", name: "林志明", email: "manager1@example.com", unit: "處長室", title: "處長", roles: [Role.manager] },
  { key: "m2", name: "張淑芬", email: "manager2@example.com", unit: "處長室", title: "副處長", roles: [Role.manager] },
  { key: "m3", name: "黃建宏", email: "chief@example.com", unit: "企劃科", title: "科長", roles: [Role.staff, Role.manager], profile: { fill: 0.9, mix: [5, 4, 0.5, 0.5] } },
  { key: "s1", name: "王雅婷", email: "staff1@example.com", unit: "企劃科", title: "專員", roles: [Role.staff], profile: { fill: 0.98, mix: [7, 3, 0, 0] } },
  { key: "s2", name: "李宗翰", email: "staff2@example.com", unit: "企劃科", title: "科員", roles: [Role.staff], profile: { fill: 0.92, mix: [4, 5, 0.5, 0.5] } },
  { key: "s3", name: "吳佩珊", email: "staff3@example.com", unit: "企劃科", title: "助理員", roles: [Role.staff], profile: { fill: 0.85, mix: [2, 5, 2, 1] } },
  { key: "s4", name: "劉冠宇", email: "staff4@example.com", unit: "資訊科", title: "分析師", roles: [Role.staff], profile: { fill: 0.95, mix: [6, 4, 0, 0] } },
  { key: "s5", name: "蔡欣怡", email: "staff5@example.com", unit: "資訊科", title: "管理師", roles: [Role.staff], profile: { fill: 0.8, mix: [3, 4, 1, 2], repeat: 0.35 } },
  { key: "s6", name: "鄭家豪", email: "staff6@example.com", unit: "資訊科", title: "助理管理師", roles: [Role.staff], profile: { fill: 0.6, mix: [1, 3, 4, 2] } },
  { key: "s7", name: "許美玲", email: "staff7@example.com", unit: "行政科", title: "專員", roles: [Role.staff], profile: { fill: 0.9, mix: [4, 5, 1, 0] } },
  { key: "s8", name: "楊承恩", email: "staff8@example.com", unit: "行政科", title: "科員", roles: [Role.staff], profile: { fill: 0.75, mix: [2, 4, 2, 2] } },
  { key: "s9", name: "謝宜蓁", email: "staff9@example.com", unit: "行政科", title: "書記", roles: [Role.staff], profile: { fill: 0.9, mix: [3, 5, 1, 1] } },
  { key: "old", name: "周俊傑", email: "staff10@example.com", unit: "行政科", title: "科員", roles: [Role.staff], profile: { fill: 0.9, mix: [3, 5, 1, 1] }, disabled: true },
];

// ───── 工作內容 ─────

export type Sample = { content: string; value?: number; unit?: string };

const STRONG: Sample[] = [
  { content: "辦理產業數位轉型說明會，共 3 場，出席廠商 86 家，會後問卷滿意度 92%", value: 3, unit: "場" },
  { content: "完成第四季補助案書面審查 12 件，其中 9 件通過並已發函通知申請單位", value: 12, unit: "件" },
  { content: "彙整各科年度預算執行情形，完成執行率報告，整體執行率 87%", value: 87, unit: "%" },
  { content: "完成資安弱點掃描與修補，處理高風險弱點 7 件，複掃全數通過", value: 7, unit: "件" },
  { content: "辦理新進人員教育訓練 1 場，參訓 24 人次，課後測驗全數及格", value: 24, unit: "人次" },
  { content: "完成委外案驗收並核銷經費 135 萬元，已辦理結案歸檔", value: 135, unit: "萬元" },
  { content: "回覆民眾陳情與首長信箱來信 15 件，平均回覆天數 1.5 天", value: 15, unit: "件" },
  { content: "撰寫年度成果報告初稿 1 份，共 32 頁，已送科長審閱", value: 1, unit: "份" },
  { content: "完成系統主機升級與資料移轉，停機 2 小時內恢復服務，無資料遺失", value: 2, unit: "小時" },
  { content: "訪視輔導廠商 4 家，完成訪視紀錄 4 份並提出改善建議", value: 4, unit: "份" },
  { content: "辦理採購案開標 2 件，均順利決標，合計節省預算 18 萬元", value: 18, unit: "萬元" },
  { content: "整理並上架開放資料集 6 份，本月累計下載 340 人次", value: 6, unit: "份" },
  { content: "召開跨機關協調會議 1 場，達成 5 項決議並完成會議紀錄", value: 1, unit: "場" },
  { content: "審核差旅費與加班費核銷案 28 件，退件補正 3 件", value: 28, unit: "件" },
  { content: "完成線上申辦系統壓力測試，尖峰回應時間由 4.2 秒降到 1.3 秒，改善 69%", value: 69, unit: "%" },
  { content: "辦理政策宣導講座 2 場，參加民眾 156 人次", value: 156, unit: "人次" },
];

const NORMAL: Sample[] = [
  { content: "修訂補助作業要點草案，已依法制意見調整第 5 點、第 8 點文字" },
  { content: "完成網站首頁改版需求訪談，整理出功能清單並交付廠商" },
  { content: "檢視委外廠商期中報告，提出修正意見並請廠商於週五前補件" },
  { content: "整理上週會議決議事項的辦理情形，更新追蹤表並通知各承辦人" },
  { content: "測試新版差勤系統的請假流程，回報兩個錯誤給廠商" },
  { content: "準備下週主管會報簡報，完成業務進度與待決事項兩個章節" },
  { content: "協助同仁排除印表機與網路連線問題，並更新設備清冊" },
  { content: "研讀新修正的採購相關函釋，整理重點提供科內同仁參考" },
  { content: "規劃明年度教育訓練課程，初步排定主題與講師名單" },
  { content: "盤點檔案室逾保存年限的公文，完成銷毀清冊初稿" },
  { content: "與廠商確認系統介接規格，敲定資料欄位與交換頻率" },
  { content: "撰寫新聞稿並聯繫媒體，說明下月開辦的補助計畫" },
  { content: "更新內部作業手冊的報支流程章節，補上常見錯誤範例" },
  { content: "參加上級機關業務聯繫會議，會後整理待辦事項並分派" },
];

const VAGUE: Sample[] = [
  { content: "持續辦理相關業務" },
  { content: "配合辦理會議相關事宜" },
  { content: "專案進行中，持續追蹤後續情形" },
  { content: "補助計畫修正案研議中" },
  { content: "公文處理中" },
];

const SHORT: Sample[] = [{ content: "開會" }, { content: "寫報告" }, { content: "處理公文" }, { content: "系統維護" }];

export const POOLS: Record<Kind, Sample[]> = { strong: STRONG, normal: NORMAL, vague: VAGUE, short: SHORT };
const KINDS: Kind[] = ["strong", "normal", "vague", "short"];

export function pickKind(mix: Profile["mix"]): Kind {
  let r = rnd() * mix.reduce((a, b) => a + b, 0);
  for (let i = 0; i < mix.length; i++) {
    r -= mix[i];
    if (r < 0) return KINDS[i];
  }
  return "normal";
}
