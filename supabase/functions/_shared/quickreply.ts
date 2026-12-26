// ボットの返事の下に出す選択肢ボタン（LINE のクイックリプライ）。
// スマホの LINE で表示され、ボタンを押すか誰かが次の発言をすると消える
import type { LineMessage } from "./line.ts";
import { isSmallTalk } from "./smalltalk.ts";

export interface QuickButton {
  type: "action";
  action: { type: "postback" | "message" | "datetimepicker"; label: string; [key: string]: string };
}

/** LINE の上限 */
export const MAX_BUTTONS = 13;
const LABEL_LIMIT = 20;
const DATA_LIMIT = 300;
const TEXT_LIMIT = 300;

/** ボタンの文字数（20字）に収める。絵文字の途中では切らない */
export function buttonLabel(text: string): string {
  if (text.length <= LABEL_LIMIT) return text;
  let out = "";
  for (const ch of text) {
    if (out.length + ch.length > LABEL_LIMIT - 1) break;
    out += ch;
  }
  return out + "…";
}

type Params = Record<string, string | number>;

const toData = (params: Params) =>
  new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();

/** 押すとボットだけに伝わるボタン。チャットには displayText が本人の発言として出る */
export function operation(label: string, params: Params, displayText = label): QuickButton {
  return {
    type: "action",
    action: { type: "postback", label: buttonLabel(label), data: toData(params), displayText },
  };
}

/** 押すと日付を選ぶ画面が開くボタン */
export function datePicker(label: string, params: Params): QuickButton {
  return {
    type: "action",
    action: { type: "datetimepicker", label: buttonLabel(label), data: toData(params), mode: "date" },
  };
}

/** 押すと、その文をそのまま送るボタン */
export function phrase(label: string, text = label): QuickButton {
  return { type: "action", action: { type: "message", label: buttonLabel(label), text } };
}

export const LIST_BUTTON = phrase("タスク一覧", "一覧");
export const PROJECTS_BUTTON = operation("案件を選ぶ", { action: "projects", page: 0 });
export const HELP_BUTTON = operation("使い方", { action: "help" });

/** ほかに合うボタンがないときに出す、いつものボタン */
export const MENU_BUTTONS: QuickButton[] = [LIST_BUTTON, PROJECTS_BUTTON, HELP_BUTTON];

/** 1件のタスクに続けてできる操作 */
export function taskButtons(taskId: number): QuickButton[] {
  return [
    datePicker("期限を決める", { action: "due", task: taskId }),
    operation("担当を決める", { action: "pick_assignee", task: taskId }),
    operation("完了にする", { action: "done", tasks: taskId }),
    LIST_BUTTON,
  ];
}

/** 完了・削除などのあとに出すボタン。changed は実際に変わったタスク */
export function statusButtons(action: string, changed: number[]): QuickButton[] {
  if (changed.length === 0) return MENU_BUTTONS;
  const undo = { action: "reopen", tasks: changed.join(",") };
  if (action === "done") {
    return [
      operation("完了を取り消す", undo),
      operation("ほかも完了にする", { action: "pick", op: "done", page: 0 }),
      LIST_BUTTON,
      PROJECTS_BUTTON,
    ];
  }
  if (action === "delete") return [operation("削除を取り消す", undo), LIST_BUTTON, PROJECTS_BUTTON];
  if (action === "dismiss") return [operation("やっぱり登録する", undo), LIST_BUTTON, PROJECTS_BUTTON];
  return changed.length === 1 ? taskButtons(changed[0]) : MENU_BUTTONS;
}

/**
 * AI が考えた「次に言いそうな一言」をボタンにする。グループでは押した発言がボット宛てと分かるよう
 * 「ボット、」を付けて送る。番号や「はい」だけのものは、別の意味に読まれるか反応しないため出さない
 */
export function choiceButtons(choices: string[], inGroup: boolean): QuickButton[] {
  return choices
    .filter((c) => !isSmallTalk(c) && !/^[#\d\s、,.]+$/.test(c.normalize("NFKC")))
    .map((c) => phrase(c, inGroup ? `ボット、${c}` : c));
}

const isValid = ({ action }: QuickButton) =>
  action.label !== "" && (action.data ?? "").length <= DATA_LIMIT && (action.text ?? "").length <= TEXT_LIMIT;

/** 同じ名前のボタンと LINE の上限を超えるボタンを除く */
export function tidyButtons(buttons: QuickButton[]): QuickButton[] {
  const seen = new Set<string>();
  return buttons.filter((b) => isValid(b) && !seen.has(b.action.label) && seen.add(b.action.label))
    .slice(0, MAX_BUTTONS);
}

/** 返事の最後のメッセージにボタンを付ける。すでに付いていれば変えない。合うものがなければいつものボタン */
export function withButtons(messages: LineMessage[], buttons: QuickButton[] = []): LineMessage[] {
  const last = messages[messages.length - 1];
  if (!last || last.quickReply) return messages;
  const items = tidyButtons(buttons);
  return [...messages.slice(0, -1), { ...last, quickReply: { items: items.length ? items : MENU_BUTTONS } }];
}

/** ボタンを外した返事（LINE がボタンを受け付けなかったときの送り直し用） */
export function withoutButtons(messages: LineMessage[]): LineMessage[] {
  return messages.map(({ quickReply: _, ...rest }) => rest);
}
