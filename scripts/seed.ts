/**
 * 建立測試用的模擬資料：人員、行事曆例外、請假、近一個月的每日填報、AI 初評、主管回應與週亮點。
 * 預設只能對本機 Firestore 模擬器的 demo- 專案執行；要寫入正式資料庫必須明確加上 --production <專案代號>。
 *
 * 用法：
 *   npm run seed              建立模擬資料（已有模擬資料時會拒絕）
 *   npm run seed -- --reset   先清空模擬器的所有資料再建立
 *   npm run seed -- --production <專案代號>
 *                             寫入 .env 所指的正式資料庫（展示用；既有資料保留，不能搭配 --reset）
 *
 * 資料盡量透過系統本身的函式寫入（createUser、addEntryRecord、setScore…），
 * 衍生欄位、通知、稽核紀錄才會和實際操作一致。AI 初評固定使用模擬模式，不會呼叫外部服務。
 * 內容以固定的亂數種子產生，每次執行結果相同（日期以執行當天往前推算）。
 */
import "dotenv/config";
import { parseArgs } from "node:util";
import { C, closeDb, col, db, rows } from "@/lib/db";
import { DayStatusType, UserStatus } from "@/lib/enums";
import type { DayDoc, EntryDoc, HighlightDigestDoc, NotificationDoc } from "@/lib/models";
import { setPassword } from "@/lib/auth/password";
import { Role } from "@/lib/auth/roles";
import { mockProvider } from "@/lib/ai/mock";
import { setAiProviderForTest } from "@/lib/ai/provider";
import { enqueueEvaluation, processEvaluation } from "@/lib/ai/queue";
import { listWorkdays, setCalendarDay } from "@/lib/calendar";
import { addEntryRecord, dayRef, getEntry } from "@/lib/entries";
import { adminCreateLeave } from "@/lib/leaves";
import { acceptAiSuggestion, addComment, markDayRead, setScore, toggleLike, toggleStar } from "@/lib/reviews";
import { getLatestRubric } from "@/lib/rubric";
import { listItems } from "@/lib/settings";
import { cleanUserInput, createUser, findUserByEmail, setUserStatus } from "@/lib/users";
import { addDays, dayOfWeek, now, resetClock, setClock, startOfWeek, taipeiDateTime, toTaipeiDateString, todayInTaipei } from "@/lib/time";

/** 本機模擬資料的登入密碼（只用在模擬器） */
const DEV_PASSWORD = "password123";

// ───── 固定種子的亂數 ─────

let seed = 20261202;
function rnd(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const chance = (p: number) => rnd() < p;
const pick = <T>(items: readonly T[]): T => items[Math.floor(rnd() * items.length)];

/** 把時鐘調到台灣某日某時（不超過實際的現在），之後照常前進。 */
function at(date: string, time: string): void {
  const target = Math.min(taipeiDateTime(date, time).getTime(), Date.now());
  const offset = target - Date.now();
  setClock(() => new Date(Date.now() + offset));
}

// ───── 人員 ─────

type Kind = "strong" | "normal" | "vague" | "short";
/** fill＝填報率；mix＝四種內容品質的比重；repeat＝照抄前一天內容的機率 */
type Profile = { fill: number; mix: [number, number, number, number]; repeat?: number };

type Person = { key: string; name: string; email: string; unit: string; title: string; roles: Role[]; profile?: Profile; disabled?: boolean };

const PEOPLE: Person[] = [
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

type Sample = { content: string; value?: number; unit?: string };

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

const POOLS: Record<Kind, Sample[]> = { strong: STRONG, normal: NORMAL, vague: VAGUE, short: SHORT };
const KINDS: Kind[] = ["strong", "normal", "vague", "short"];

function pickKind(mix: Profile["mix"]): Kind {
  let r = rnd() * mix.reduce((a, b) => a + b, 0);
  for (let i = 0; i < mix.length; i++) {
    r -= mix[i];
    if (r < 0) return KINDS[i];
  }
  return "normal";
}

const GOOD_COMMENTS = [
  "數字很清楚，辛苦了！",
  "這件處理得很快，謝謝。",
  "成果明確，可以分享給其他科參考。",
  "做得很好，後續成效也請持續回報。",
  "這個進度超出預期，謝謝你的投入。",
];
const OK_COMMENTS = ["收到，請持續推進。", "請再補充後續的規劃與時程。", "了解，有需要協調的地方再跟我說。"];
const WEAK_COMMENTS = [
  "內容太簡略，請說明實際完成了什麼。",
  "下次請補上具體的進度或數量，比較看得出成果。",
  "這幾天的內容很像，請寫出當天的實際進展。",
];

type Made = { id: number; userId: number; workDate: string; kind: Kind; aiScore: number | null };

async function main() {
  const { values } = parseArgs({ options: { reset: { type: "boolean" }, production: { type: "string" } } });

  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const project = process.env.FIREBASE_PROJECT_ID;
  const production = values.production !== undefined;
  if (production) {
    // 寫入正式資料庫：必須明確打出專案代號，且不能同時連著模擬器；不提供清空功能
    if (host) throw new Error("指定了 --production，但 .env 設定了 FIRESTORE_EMULATOR_HOST（會連到模擬器）。請先移除該設定。");
    if (!project || values.production !== project) {
      throw new Error(`--production 後面的專案代號（${values.production || "未填"}）必須和 .env 的 FIREBASE_PROJECT_ID（${project ?? "未設定"}）相同。`);
    }
    if (values.reset) throw new Error("正式資料庫不提供 --reset（不會清空正式資料）。");
    console.log(`注意：模擬資料將寫入正式資料庫 ${project}，既有資料會保留。`);
  } else {
    if (!host || !project?.startsWith("demo-")) {
      throw new Error(
        "模擬資料預設只能建立在本機模擬器的 demo- 專案：請在 .env 設定 FIRESTORE_EMULATOR_HOST 與 FIREBASE_PROJECT_ID（例如 demo-kpi-check）。" +
          "要寫入正式資料庫請加上 --production <專案代號>。",
      );
    }
    try {
      await fetch(`http://${host}/`);
    } catch {
      throw new Error(`連不到 Firestore 模擬器（${host}）。請先在另一個視窗執行 npm run emulators。`);
    }
  }

  if (values.reset) {
    const res = await fetch(`http://${host}/emulator/v1/projects/${project}/databases/(default)/documents`, { method: "DELETE" });
    if (!res.ok) throw new Error(`清空模擬器失敗：HTTP ${res.status}`);
    console.log("已清空模擬器的所有資料。");
  } else if (await findUserByEmail(PEOPLE[0].email)) {
    throw new Error(
      production
        ? "正式資料庫已經有模擬資料了（admin@example.com 已存在），不會重複建立。"
        : "已經有模擬資料了。要重新建立請執行：npm run seed -- --reset（會先清空模擬器的所有資料）",
    );
  }

  // AI 初評固定用模擬模式，不呼叫外部服務
  setAiProviderForTest(mockProvider);

  const today = todayInTaipei();
  const from = startOfWeek(addDays(today, -28));
  at(from, "08:00");

  // 清單與評分標準的預設值
  await listItems("unit");
  await getLatestRubric();

  // ── 人員 ──
  const ids = new Map<string, number>();
  for (const person of PEOPLE) {
    const result = await createUser(cleanUserInput(person), ids.get("admin") ?? null);
    if (!result.ok) throw new Error(`建立人員失敗：${person.name} ${JSON.stringify(result.errors)}`);
    ids.set(person.key, result.userId);
  }
  const id = (key: string) => ids.get(key)!;
  const adminId = id("admin");
  // 本機模擬資料給所有人同一組密碼，方便切換身份測試；正式資料庫不設定密碼（模擬人員無法登入）
  if (!production) {
    for (const userId of ids.values()) await setPassword(userId, DEV_PASSWORD);
  }
  console.log(`已建立 ${PEOPLE.length} 位人員。`);

  // ── 行事曆：三週前的週五放假 ──
  const holiday = addDays(startOfWeek(today), -17);
  await setCalendarDay(adminId, { date: holiday, type: "holiday", note: "彈性放假（模擬資料）" });

  // ── 請假 ──
  const lastMonday = addDays(startOfWeek(today), -7);
  const leaves: [string, string, string][] = [
    ["s3", addDays(lastMonday, 1), addDays(lastMonday, 3)],
    ["s7", addDays(lastMonday, -10), addDays(lastMonday, -10)],
    ["s8", addDays(lastMonday, -4), addDays(lastMonday, -3)],
    ["s2", addDays(startOfWeek(today), 8), addDays(startOfWeek(today), 9)],
    ["m3", addDays(lastMonday, 4), addDays(lastMonday, 4)],
  ];
  const onLeave = new Set<string>();
  for (const [key, start, end] of leaves) {
    const result = await adminCreateLeave(adminId, id(key), { startDate: start, endDate: end });
    if (!result.ok) throw new Error(`建立請假失敗：${JSON.stringify(result.errors)}`);
    for (let d = start; d <= end; d = addDays(d, 1)) onLeave.add(`${key}_${d}`);
  }

  // ── 每日填報與 AI 初評 ──
  const workdays = await listWorkdays(from, today);
  const staff = PEOPLE.filter((p) => p.profile);
  const made: Made[] = [];
  const lastContent = new Map<string, Sample>();
  let statusDays = 0;

  for (const [index, date] of workdays.entries()) {
    const isToday = date === today;
    for (const person of staff) {
      const profile = person.profile!;
      if (person.disabled && index >= 6) continue;
      if (onLeave.has(`${person.key}_${date}`)) continue;
      // 今天只有一部分人已經填報，其餘留給催填信
      if (!chance(isToday ? profile.fill * 0.5 : profile.fill)) continue;

      const hour = 10 + Math.floor(rnd() * 8);
      const minute = Math.floor(rnd() * 60);
      at(date, `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);

      if (chance(0.07)) {
        const day: DayDoc = { userId: id(person.key), workDate: date, entryCount: 0, status: chance(0.6) ? DayStatusType.routine : DayStatusType.out, updatedAt: now() };
        await dayRef(day.userId, date).set(day);
        statusDays++;
        continue;
      }

      const count = rnd() < 0.5 ? 1 : rnd() < 0.7 ? 2 : 3;
      const used = new Set<string>();
      for (let n = 0; n < count; n++) {
        let kind = pickKind(profile.mix);
        let sample = pick(POOLS[kind]);
        const previous = lastContent.get(person.key);
        if (n === 0 && previous && profile.repeat && chance(profile.repeat)) {
          sample = previous;
          kind = "normal";
        }
        if (used.has(sample.content)) continue;
        used.add(sample.content);
        // 少數明顯不合理的數字，讓「數字可能不合理」的提醒有資料
        if (kind === "strong" && chance(0.03)) sample = { content: "辦理政策宣導活動 1500 場，民眾反應熱烈", value: 1500, unit: "場" };

        const result = await addEntryRecord(
          id(person.key),
          date,
          { content: sample.content, quantValue: sample.value ?? null, quantUnit: sample.unit ?? null, recommended: kind === "strong" && chance(0.3) },
          { createdAt: now() },
        );
        if (!result.ok) throw new Error(result.message);
        const evaluationId = await enqueueEvaluation(result.entryId);
        if (evaluationId) await processEvaluation(evaluationId);
        const entry = await getEntry(result.entryId);
        made.push({ id: result.entryId, userId: id(person.key), workDate: date, kind, aiScore: entry?.ai?.score ?? null });
        if (n === 0) lastContent.set(person.key, sample);
      }
    }
    process.stdout.write(`\r填報與 AI 初評：${index + 1}/${workdays.length} 個工作日`);
  }
  console.log(`\n已建立 ${made.length} 筆成果、${statusDays} 天快速狀態。`);

  // ── 停用一位同仁 ──
  at(workdays[Math.min(6, workdays.length - 1)], "09:00");
  await setUserStatus(id("old"), UserStatus.disabled, adminId);

  // ── 主管回應：隔一個工作日處理；最近兩個工作日的成果大多還沒回應 ──
  const starredOn = new Map<number, string>();
  const readDone = new Set<string>();
  const read = async (managerId: number, e: Made) => {
    const key = `${managerId}_${e.userId}_${e.workDate}`;
    if (readDone.has(key)) return;
    readDone.add(key);
    await markDayRead(managerId, e.userId, e.workDate);
  };
  const must = async (result: Promise<{ ok: boolean; message?: string }>) => {
    const r = await result;
    if (!r.ok) throw new Error(`主管回應失敗：${r.message}`);
  };
  let reviewed = 0;

  for (const [index, date] of workdays.entries()) {
    const reviewDate = workdays[index + 1];
    if (!reviewDate) break;
    const age = workdays.length - 1 - index;
    const fraction = age >= 3 ? 1 : age === 2 ? 0.5 : 0;

    for (const e of made.filter((m) => m.workDate === date)) {
      if (!chance(fraction)) continue;
      let scored = false;

      // 處長：主要的評分者
      if (chance(0.85)) {
        at(reviewDate, "09:30");
        await read(id("m1"), e);
        const roll = rnd();
        if (e.aiScore !== null && roll < 0.6) {
          await must(acceptAiSuggestion(id("m1"), e.id));
          scored = true;
        } else if (roll < 0.9) {
          const base = e.aiScore ?? 3;
          const score = Math.max(1, Math.min(5, base + (chance(0.5) ? 1 : -1)));
          await must(setScore(id("m1"), e.id, score));
          // 偶爾事後改分，留下分數修改歷程
          if (chance(0.08)) await must(setScore(id("m1"), e.id, Math.max(1, Math.min(5, score + (score >= 4 ? -1 : 1)))));
          scored = true;
        }
        if (e.kind === "strong" ? chance(0.6) : e.kind === "normal" && chance(0.25)) await must(toggleLike(id("m1"), e.id));
        if (chance(0.18)) {
          const pool = e.kind === "strong" ? GOOD_COMMENTS : e.kind === "normal" ? OK_COMMENTS : WEAK_COMMENTS;
          await must(addComment(id("m1"), e.id, pick(pool)));
        }
        if (e.kind === "strong" && chance(0.22)) {
          await must(toggleStar(id("m1"), e.id));
          starredOn.set(e.id, reviewDate);
        }
        reviewed++;
      }

      // 副處長：看一部分，偶爾補評分
      if (chance(0.4)) {
        at(reviewDate, "11:00");
        await read(id("m2"), e);
        if (e.kind === "strong" || e.kind === "normal" ? chance(0.6) : false) await must(toggleLike(id("m2"), e.id));
        if (chance(0.1)) await must(addComment(id("m2"), e.id, pick(e.kind === "vague" || e.kind === "short" ? WEAK_COMMENTS : GOOD_COMMENTS)));
        if (!scored && chance(0.4)) await must(setScore(id("m2"), e.id, Math.max(1, Math.min(5, e.aiScore ?? 3))));
      }

      // 科長（兼同仁）：只按 👍，不能回應自己的成果
      if (e.userId !== id("m3") && e.kind === "strong" && chance(0.35)) {
        at(reviewDate, "14:00");
        await read(id("m3"), e);
        await must(toggleLike(id("m3"), e.id));
      }
    }
    process.stdout.write(`\r主管回應：${index + 1}/${workdays.length - 1} 個工作日`);
  }
  console.log(`\n已回應 ${reviewed} 筆成果，其中 ⭐ ${starredOn.size} 筆。`);
  resetClock();

  // ── 通知：兩天前的視為已寄回饋信，五天前的視為已讀 ──
  const notifications = rows<NotificationDoc>(await col(C.notifications).get());
  const emailedBefore = taipeiDateTime(addDays(today, -1), "00:00");
  const readBefore = taipeiDateTime(addDays(today, -5), "00:00");
  for (let i = 0; i < notifications.length; i += 400) {
    const batch = db().batch();
    for (const n of notifications.slice(i, i + 400)) {
      if (n.createdAt >= emailedBefore) continue;
      const day = toTaipeiDateString(n.createdAt);
      batch.update(col(C.notifications).doc(n.id), {
        emailedAt: taipeiDateTime(day, "17:30"),
        ...(n.createdAt < readBefore ? { readAt: taipeiDateTime(day, "18:10") } : {}),
      });
    }
    await batch.commit();
  }

  // ── 週亮點：前幾週的 ⭐ 視為已列入當週的亮點信；本週的留給下一封 ──
  const thisWeek = startOfWeek(today);
  const byWeek = new Map<string, number[]>();
  for (const [entryId, date] of starredOn) {
    const monday = startOfWeek(date);
    if (monday >= thisWeek) continue;
    byWeek.set(monday, [...(byWeek.get(monday) ?? []), entryId]);
  }
  for (const [monday, entryIds] of [...byWeek].sort()) {
    const runDate = (await listWorkdays(monday, addDays(monday, 6))).at(-1);
    if (!runDate) continue;
    const digestId = `${String(taipeiDateTime(runDate, "16:00").getTime()).padStart(15, "0")}000000seed`;
    const digest: HighlightDigestDoc = { id: digestId, runDate, sentAt: taipeiDateTime(runDate, "16:00"), entryIds: entryIds.sort((a, b) => a - b) };
    const batch = db().batch();
    batch.create(col(C.highlightDigests).doc(digestId), digest);
    for (const entryId of entryIds) batch.update(col(C.entries).doc(String(entryId)), { highlightDigestId: digestId });
    await batch.commit();
  }

  // ── 人員的啟用日往前調到資料起始日，過去的工作日才會算應填日 ──
  const startedAt = taipeiDateTime(from, "08:00");
  const batch = db().batch();
  for (const userId of ids.values()) batch.update(col(C.users).doc(String(userId)), { activatedAt: startedAt, createdAt: startedAt });
  await batch.commit();

  const entries = rows<EntryDoc>(await col(C.entries).get());
  const scoredCount = entries.filter((e) => e.currentScore !== null).length;
  const weekdayNames = ["日", "一", "二", "三", "四", "五", "六"];
  console.log("");
  console.log("模擬資料建立完成");
  console.log(`  期間：${from}～${today}（${workdays.length} 個工作日；${holiday}（${weekdayNames[dayOfWeek(holiday)]}）設為放假）`);
  console.log(`  成果 ${entries.length} 筆：已評分 ${scoredCount}、尚未回應 ${entries.filter((e) => !e.responded).length}、⭐ ${entries.filter((e) => e.starred).length}`);
  console.log(`  請假 ${leaves.length} 筆、通知 ${notifications.length} 則`);
  console.log("");
  console.log(production ? "模擬人員（@example.com 收不到信，無法登入）：" : `登入帳號（密碼都是 ${DEV_PASSWORD}）：`);
  for (const person of PEOPLE) {
    const roles = person.roles.map((r) => ({ staff: "一般同仁", manager: "主管", admin: "系統管理員" })[r]).join("＋");
    console.log(`  ${person.email.padEnd(22)} ${person.name}　${person.unit} ${person.title}（${roles}${person.disabled ? "，已停用" : ""}）`);
  }
}

main()
  .catch((error) => {
    console.error(`\n${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
