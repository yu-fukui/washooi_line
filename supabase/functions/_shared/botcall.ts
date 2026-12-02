// 通知先グループで、ボット宛ての発言（@メンション、または「ボット」「ワッショイ」で始まる文）を見分ける
import type { LineEvent } from "./line.ts";

const CALL_PREFIX = /^(?:ボット|bot|ワッショイ|わっしょい)[\s、,:：]+/i;

// 呼びかけがなくても、タスクの操作だと分かる書き出し（「タスクに追加」「#40 …」「12は…」など）
const INSTRUCTION_PATTERNS = [
  /^タスク(?:に|を|へ)?(?:追加|登録|削除|変更|して)/,
  /タスク(?:に|へ)(?:追加|入れて|して)/,
  /^(?:追加|削除|変更)[\s:：]/,
  /^#\d+/,
  /^\d+\s*(?:番|は|を|の(?:期限|担当|内容|案件))/,
];

/** 呼びかけがなくても、タスクへの指示として読むべき発言なら true */
export function looksLikeInstruction(text: string | undefined): boolean {
  if (!text) return false;
  const t = text.normalize("NFKC").trim();
  return INSTRUCTION_PATTERNS.some((re) => re.test(t));
}

/** ボット宛てなら呼びかけ部分を除いた本文を返す。ボット宛てでなければ null */
export function botCall(message: LineEvent["message"]): string | null {
  const text = message?.text;
  if (!text) return null;
  const self = message.mention?.mentionees?.find((m) => m.isSelf);
  if (self) {
    const rest = (text.slice(0, self.index) + text.slice(self.index + self.length)).trim();
    return rest || null;
  }
  const normalized = text.normalize("NFKC").trim();
  const m = normalized.match(CALL_PREFIX);
  if (!m) return null;
  return normalized.slice(m[0].length).trim() || null;
}
