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
import { ROLE_LABELS } from "@/lib/auth/roles";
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
import { chance, pick, pickKind, PEOPLE, POOLS, rnd, type Kind, type Sample } from "./seed-data";

/** 本機模擬資料的登入密碼（只用在模擬器） */
const DEV_PASSWORD = "password123";

/** 把時鐘調到台灣某日某時（不超過實際的現在），之後照常前進。 */
function at(date: string, time: string): void {
  const target = Math.min(taipeiDateTime(date, time).getTime(), Date.now());
  const offset = target - Date.now();
  setClock(() => new Date(Date.now() + offset));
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

      // 每位同仁有填報的日子都是 2～3 筆成果
      const count = chance(0.5) ? 2 : 3;
      const used = new Set<string>();
      for (let n = 0; n < count; n++) {
        let kind = pickKind(profile.mix);
        let sample = pick(POOLS[kind]);
        const previous = lastContent.get(person.key);
        if (n === 0 && previous && profile.repeat && chance(profile.repeat)) {
          sample = previous;
          kind = "normal";
        }
        // 同一天不重複同一句內容：抽到重複的就重抽，確保筆數足夠
        for (let retry = 0; used.has(sample.content) && retry < 20; retry++) {
          kind = pickKind(profile.mix);
          sample = pick(POOLS[kind]);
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
    const roles = person.roles.map((r) => ROLE_LABELS[r]).join("＋");
    console.log(`  ${person.email.padEnd(22)} ${person.name}　${person.unit} ${person.title}（${roles}${person.disabled ? "，已停用" : ""}）`);
  }
}

main()
  .catch((error) => {
    console.error(`\n${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
