import { createHmac, randomBytes } from "node:crypto";

/** 產生不可預測的 token（32 bytes，base64url）。只放進 cookie 或信件連結，不存資料庫。 */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * token 的雜湊值，資料庫只存這個（spec.md 第 7 節）。
 * 用 HMAC 加上 SESSION_SECRET，資料庫外洩也無法反推或偽造。
 */
export function hashToken(token: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET 未設定或少於 32 字元，請參考 .env.example");
  }
  return createHmac("sha256", secret).update(token).digest("hex");
}
