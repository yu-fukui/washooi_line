// メインチャット・通知先グループの会話の記録。返事をするときに直前のやり取りを AI に読ませる
import { type DB, must } from "./db.ts";
import type { LineMessage } from "./line.ts";

/** 返事のときに読む会話の範囲 */
export const HISTORY_HOURS = 24;
export const HISTORY_LIMIT = 30;

export interface HistoryEntry {
  speaker: "user" | "bot";
  name: string; // 発言者の表示名（ボットは「ボット」）
  text: string;
  sentAt: string;
}

/** 人の発言を記録する（同じメッセージの再送は無視） */
export async function logUserMessage(
  sb: DB,
  chatId: string,
  senderId: string | undefined,
  lineMessageId: string,
  text: string,
  sentAt: Date,
) {
  const { error } = await sb.from("conversation_log").upsert(
    {
      line_chat_id: chatId,
      speaker: "user",
      sender_id: senderId ?? null,
      line_message_id: lineMessageId,
      text,
      sent_at: sentAt.toISOString(),
    },
    { onConflict: "line_message_id", ignoreDuplicates: true },
  );
  // 記録できなくても返事は止めない
  if (error) console.warn("conversation log failed", error.message);
}

/** 送信取り消しされた発言を記録から消す */
export async function deleteLoggedMessage(sb: DB, lineMessageId: string) {
  const { error } = await sb.from("conversation_log").delete().eq("line_message_id", lineMessageId);
  if (error) console.warn("conversation log delete failed", error.message);
}

/** ボットが送った返事を記録する */
export async function logBotMessages(sb: DB, chatId: string, messages: LineMessage[]) {
  const text = messages.map((m) => (m.type === "text" ? m.text : m.altText ?? "")).filter(Boolean).join("\n");
  if (!text) return;
  const { error } = await sb.from("conversation_log").insert({ line_chat_id: chatId, speaker: "bot", text });
  if (error) console.warn("conversation log failed", error.message);
}

/** 直近の会話を古い順に返す。いま返事をしようとしている発言（excludeMessageId）は含めない */
export async function loadHistory(sb: DB, chatId: string, excludeMessageId?: string): Promise<HistoryEntry[]> {
  const since = new Date(Date.now() - HISTORY_HOURS * 60 * 60 * 1000).toISOString();
  let query = sb.from("conversation_log").select("speaker, sender_id, line_message_id, text, sent_at")
    .eq("line_chat_id", chatId).gte("sent_at", since).order("sent_at", { ascending: false }).limit(HISTORY_LIMIT + 1);
  if (excludeMessageId) query = query.or(`line_message_id.is.null,line_message_id.neq.${excludeMessageId}`);
  const rows = must(await query) as {
    speaker: "user" | "bot";
    sender_id: string | null;
    line_message_id: string | null;
    text: string;
    sent_at: string;
  }[];
  const recent = rows.slice(0, HISTORY_LIMIT).reverse();

  const ids = [...new Set(recent.flatMap((r) => (r.sender_id ? [r.sender_id] : [])))];
  const members = ids.length
    ? must(await sb.from("members").select("line_user_id, display_name").in("line_user_id", ids)) as {
      line_user_id: string;
      display_name: string;
    }[]
    : [];
  const nameOf = new Map(members.map((m) => [m.line_user_id, m.display_name]));

  return recent.map((r) => ({
    speaker: r.speaker,
    name: r.speaker === "bot" ? "ボット" : (r.sender_id && nameOf.get(r.sender_id)) || "メンバー",
    text: r.text,
    sentAt: r.sent_at,
  }));
}
