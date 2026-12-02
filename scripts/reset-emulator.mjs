// 清空本機 Firestore 模擬器中開發專案的所有資料（端對端驗證前使用）。
// 只會對模擬器執行：沒有設定 FIRESTORE_EMULATOR_HOST 時拒絕，絕不會動到正式的 Firestore。
// 用法：npm run db:reset
import "dotenv/config";

const host = process.env.FIRESTORE_EMULATOR_HOST;
const project = process.env.FIREBASE_PROJECT_ID;
if (!host || !project) {
  console.error("只能清空模擬器的資料：請在 .env 設定 FIRESTORE_EMULATOR_HOST 與 FIREBASE_PROJECT_ID。");
  process.exit(1);
}
const res = await fetch(`http://${host}/emulator/v1/projects/${project}/databases/(default)/documents`, { method: "DELETE" });
if (!res.ok) {
  console.error(`清空失敗：HTTP ${res.status}（模擬器是否已啟動？執行 npm run emulators）`);
  process.exit(1);
}
console.log(`已清空模擬器中專案 ${project} 的所有資料。`);
