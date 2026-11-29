// AI の読み取りが失敗し続けたときに、メインチャットへ知らせる文面を作る
export interface Failure {
  reason: string;
  action: string | null;
  urgent: boolean; // 待っても直らない（残高不足・キー無効など）ならすぐ知らせる
}

export function describeFailure(error: string): Failure {
  if (/credit balance is too low/i.test(error)) {
    return {
      reason: "Claude API の利用残高が足りません",
      action: "Anthropic Console（console.anthropic.com）の「Plans & Billing」で残高を追加してください",
      urgent: true,
    };
  }
  if (/\b401\b|authentication_error|invalid x-api-key/i.test(error)) {
    return {
      reason: "Claude API のキーが使えなくなっています",
      action: "Supabase の Edge Functions の Secrets で ANTHROPIC_API_KEY を確認してください",
      urgent: true,
    };
  }
  return { reason: "AI の処理でエラーが続いています", action: null, urgent: false };
}

export function formatAlert(failure: Failure, pending: number): string {
  return [
    "⚠️ 案件チャットのタスク読み取りが止まっています",
    `理由: ${failure.reason}`,
    `読み取り待ちの発言: ${pending}件（消えてはいません。直れば自動で読み取ります）`,
    ...(failure.action ? [failure.action] : []),
  ].join("\n");
}

export const RECOVERY_TEXT = "✅ タスク読み取りが再開しました。止まっていた間の会話も読み取りました。";
