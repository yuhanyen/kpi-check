/** 管理員切換身份檢視的規則（AC-2.7）。登入狀態與畫面的部分需以瀏覽器驗證。 */
import { describe, expect, it } from "vitest";
import { ACTION_LABELS } from "@/lib/audit";
import { UserStatus } from "@/lib/enums";
import { Role } from "@/lib/auth/roles";
import { viewAsError } from "@/lib/auth/view-as";

const admin = { id: 1, roles: [Role.admin] };

describe("AC-2.7 切換身份檢視的規則", () => {
  it("管理員可以檢視啟用中的其他人員（含其他管理員）", () => {
    expect(viewAsError(admin, { id: 2, status: UserStatus.active })).toBeNull();
  });

  it("不是管理員不能切換", () => {
    expect(viewAsError({ id: 3, roles: [Role.manager, Role.staff] }, { id: 2, status: UserStatus.active })).toContain("只有系統管理員");
  });

  it("不能切換成自己", () => {
    expect(viewAsError(admin, { id: 1, status: UserStatus.active })).toContain("自己");
  });

  it("不能切換成已停用的人員", () => {
    expect(viewAsError(admin, { id: 2, status: UserStatus.disabled })).toContain("已停用");
  });

  it("稽核紀錄有對應的動作名稱", () => {
    expect(ACTION_LABELS.view_as).toBe("切換身份檢視");
  });
});
