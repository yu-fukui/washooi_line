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
  const limit = error.match(
    /reached your specified API usage limits\. You will regain access on (\d{4}-\d{2}-\d{2}) at (\d{2}:\d{2}) UTC/i,
  );
  if (limit) {
    const resume = new Date(`${limit[1]}T${limit[2]}:00Z`);
    const jst = new Date(resume.getTime() + 9 * 60 * 60 * 1000);
    const when = `${jst.getUTCMonth() + 1}/${jst.getUTCDate()} ${jst.getUTCHours()}時`;
    return {
      reason: `Claude API の利用上限額（Anthropic Console で設定した月の上限）に達しました。${when}に自動で再開します`,
      action: "すぐ再開するには、Anthropic Console（console.anthropic.com）の「Limits」で上限額を引き上げてください",
      urgent: true,
    };
  }
  // 429 の rate_limit_error は一時的なものなので、ここでは扱わない
  if (/usage limits?/i.test(error) && /\b400\b/.test(error)) {
    return {
      reason: "Claude API の利用上限に達しています",
      action: "Anthropic Console（console.anthropic.com）の「Limits」を確認してください",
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
