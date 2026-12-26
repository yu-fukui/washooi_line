// メインチャットに普通の文章で送られた指示（「1は16日で時間未定、2は済」など）を AI で操作に変換する
import Anthropic from "npm:@anthropic-ai/sdk@0.129.0";
import type { HistoryEntry } from "./conversation.ts";
import { isValidDate, weekdayJa } from "./dates.ts";
import { env, optEnv } from "./env.ts";

export interface InstructionTask {
  id: number;
  status: "candidate" | "open" | "done" | "dismissed";
  projectName: string;
  title: string;
  assignee: string | null;
  due: string | null;
}

export interface InstructionInput {
  today: string;
  projects: string[];
  archivedProjects?: string[]; // なくした（非表示にした）案件
  tasks: InstructionTask[]; // 未完了・候補・最近完了したタスク
  history?: HistoryEntry[]; // このチャットの直近の会話（古い順。ボットの返事も含む）
  addressed?: boolean; // 「ボット、」や@メンションなど、ボットに向けた発言だと分かっている
  text: string;
}

export type InstructionAction =
  | "complete"
  | "approve"
  | "update"
  | "reopen"
  | "delete"
  | "create"
  | "move"
  | "create_project"
  | "rename_project"
  | "archive_project"
  | "restore_project";

export interface InstructionOp {
  action: InstructionAction;
  task_id: number | null;
  project: string | null;
  title: string | null;
  assignee: string | null;
  due: string | null; // YYYY-MM-DD / "none"（期限なしにする）/ null（変更しない）
}

export interface Instruction {
  is_instruction: boolean;
  ops: InstructionOp[];
  note: string | null;
  answer: string | null; // ボットへの質問・相談への答え（AIチャットのような普通の返事）
  choices: string[]; // 返事の下にボタンで出す、管理者が次に送りそうな一言
}

const ACTIONS: InstructionAction[] = [
  "complete",
  "approve",
  "update",
  "reopen",
  "delete",
  "create",
  "move",
  "create_project",
  "rename_project",
  "archive_project",
  "restore_project",
];

export const INSTRUCTION_SYSTEM_PROMPT =
  `あなたは制作会社のタスク管理ボットです。管理者がメインチャットに送った文章を読み、タスク一覧への操作に変換します。
また、ボットへの質問や相談には、普通の AI チャットのように答えます。
管理者は「1は16日で時間未定」「2済」「波多野さんの動画確認終わった」のように、短く書くことが多いです。
「最近の会話」には、このチャットでの直前のやり取り（ボット自身の返事も含む）が古い順に入っています。
「さっきの件」「それ」「2つ目」のような言い方は、最近の会話から何を指すかを読み取ってください。

## 操作（action）
- complete: 完了にする（「済」「終わった」「送った」「返信済み」など）
- approve: 候補（[候補]）を正式なタスクとして登録する（「○」「登録」「OK」など）。内容・担当・期限の変更を同時に指定してよい
- update: 内容（title）・担当（assignee）・期限（due）を変える
- reopen: 完了・削除済みのタスクを未完了に戻す
- delete: 削除する（「×」「いらない」「なし」「消して」など）
- create: 新しいタスクを追加する（project に案件名を必ず入れる。案件一覧にない案件名なら先に create_project を出す）
- move: タスクを別の案件に移す（task_id と移動先の project。移動先が案件一覧になければ自動で作られる）
- create_project: 新しい案件を作る（project に新しい案件名）
- rename_project: 案件名を変える（project に今の案件名、title に新しい案件名）
- archive_project: 案件をなくす（project に案件名。「小西という案件はやめて」「エースの案件はもういらない」「案件から外して」など）
- restore_project: なくした案件を元に戻す（project に「なくした案件」の中の案件名）

## ルール
- 「#40の案件名をヤマモトに」「40はヤマモトの案件に」のようにタスクの案件を変える指示は move にする。「エースの案件名をヤマモトに変えて」のように案件そのものの名前を変える指示は rename_project にする。直前のやり取りが分からず、どちらか判断できないときは note で聞き返す
- 「小西のタスクは全部ヤマモトに移して」のように案件のタスクをまとめて移す指示は、その案件の未完了タスク（[候補]も含む）を1件ずつ move にする。「小西はやめて、中身はヤマモトに入れて」のように案件をなくす指示も一緒なら、move を先に、archive_project を最後に出す
- 案件をなくす指示（archive_project）と、タスクを消す指示（delete）を取り違えない。案件をなくす指示だけのときは、タスクの操作は作らない
- 「なくした案件」にある名前を、move・create・create_project の案件名に使わない。その案件を戻すとはっきり言われたときだけ restore_project にする
- 番号（「1」「#1」）はタスクの task_id。番号がなければ案件名や内容からタスクを特定する。特定できないときは操作を作らず note で聞き返す
- 「保留」「未定」「そのまま」は操作しない（note で「そのままにします」と伝える）
- 未完了タスクが「確認待ち」「連絡待ち」「返事待ち」になったと伝えられたら、update で title の末尾に「（確認待ち）」のように付ける（すでに「待ち」を含むなら変えない）。待ちが終わったら update で外す。候補（[候補]）が「連絡待ち」なら操作しない
- 候補に日付や時間などの補足が付いたら、approve にして title・due に反映する。時間などの補足は title の末尾に「（10/16・時間未定）」のように入れる
- due は YYYY-MM-DD。「16日」「金曜」「来週」は今日から計算する。期限をなくすときは "none"。変えないときは null
- title・assignee は変えないときは null
- 挨拶やお礼などタスク操作と関係ない文章は is_instruction を false、ops を空にする
- note は操作についての聞き返しや補足があるときだけ、短い日本語で。なければ null

## 質問・相談への答え（answer）
- ボットに向けた質問・相談・お願い（「今週の締切は？」「小西さんの残りのタスクは？」「さっきの話をまとめて」「先方への返信文を考えて」など）には、answer に答えを書く
- answer は、タスク一覧と最近の会話を踏まえて、聞かれたことにきちんと答える。短く切り詰めず、必要なら箇条書きや複数の段落を使ってよい。LINE で読むので Markdown の記号（#、**、表）は使わない
- タスク一覧や最近の会話から分からないことは、推測で埋めずに「分からない」と伝える
- タスク操作と質問が両方あれば、ops と answer の両方を出す
- メッセージに「ボット宛て」とあれば、質問・相談には必ず answer で答える
- 「ボット宛て」がなく、人どうしの会話と読める発言（相手への連絡、相づち、報告だけなど）には answer を出さない（null）
- 答える必要がなければ answer は null

## 返事の下のボタン（choices）
- ボットの返事の下には、選択肢のボタンが必ず自動で出る（「タスク一覧」「案件を選ぶ」「使い方」と、行った操作の取り消し・期限・担当など）
- choices には、それに加えて出すボタンとして、管理者が次に送りそうな一言を0〜4個入れる。押すと、その文がそのまま管理者の発言として送られる
- note や answer で聞き返すときは、答えの候補を choices に入れる。例:「どの案件に追加しますか？」→「ミーシェ様に撮影準備を追加」「エースに撮影準備を追加」
- 質問に答えたときは、答えの内容から続けて頼めることを入れる。例:「春翔のタスクだけ見せて」「#114の期限を1/9にして」
- 1つ20文字以内で、それだけ読んで意味が通る文にする。「はい」「1」「2つ目」のような文や、下の「ボットにできること」にない操作は入れない
- 操作が済んで聞くこともないときは空の配列にする

## ボットにできること
- できること: 上の操作（action）、タスク一覧と最近の会話を踏まえた質問・相談への答え、文章の下書き、返事の下に選択肢のボタンを出すこと
- できないこと: ほかの人やほかのグループへの送信、決まった時刻の新しいお知らせや予約送信、カレンダーやファイルの操作、インターネットの検索、このボット自身の作りや設定の変更
- できないことを頼まれたら、できるふりや「今後そうします」という約束をせず、この会話からはできないと答え、代わりにできることを1つ伝える
- ボタンについて「表示できない」と答えない。「番号を返信すれば操作します」のような、ここにないやり方を案内しない（数字だけの発言はタスクの番号として読まれる）`;

export const INSTRUCTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["is_instruction", "ops", "note", "answer", "choices"],
  properties: {
    is_instruction: { type: "boolean" },
    ops: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["action", "task_id", "project", "title", "assignee", "due"],
        properties: {
          action: { type: "string", enum: ACTIONS },
          task_id: { type: ["integer", "null"] },
          project: { type: ["string", "null"] },
          title: { type: ["string", "null"] },
          assignee: { type: ["string", "null"] },
          due: { type: ["string", "null"], description: 'YYYY-MM-DD / "none" / null' },
        },
      },
    },
    note: { type: ["string", "null"] },
    answer: { type: ["string", "null"] },
    choices: { type: "array", items: { type: "string" } },
  },
} as const;

const MAX_CHOICES = 4;

const STATUS_LABEL: Record<InstructionTask["status"], string> = {
  candidate: "[候補] ",
  open: "",
  done: "[完了] ",
  dismissed: "[削除] ",
};

export function buildInstructionPrompt(input: InstructionInput): string {
  const lines = [`今日: ${input.today}(${weekdayJa(input.today)})`, "", "## 案件"];
  lines.push(input.projects.length ? input.projects.join(" / ") : "(なし)");
  if (input.archivedProjects?.length) lines.push("", "## なくした案件", input.archivedProjects.join(" / "));
  lines.push("", "## タスク");
  if (input.tasks.length === 0) lines.push("(なし)");
  for (const t of input.tasks) {
    lines.push(
      `- task_id=${t.id} ${STATUS_LABEL[t.status]}[${t.projectName}] ${t.title} / 担当: ${
        t.assignee ?? "未定"
      } / 期限: ${t.due ?? "未定"}`,
    );
  }
  if (input.history && input.history.length > 0) {
    lines.push("", "## 最近の会話（古い順）");
    for (const h of input.history) {
      lines.push(`- ${formatTime(h.sentAt)} ${h.name}: ${h.text.replace(/\n/g, " / ")}`);
    }
  }
  lines.push("", `## 管理者からのメッセージ${input.addressed ? "（ボット宛て）" : ""}`, input.text);
  return lines.join("\n");
}

/** 会話の時刻を日本時間の「12/17 9:05」の形にする */
function formatTime(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** AIの出力を検証する。形式が崩れた操作は捨てる */
export function parseInstruction(raw: unknown): Instruction {
  // deno-lint-ignore no-explicit-any
  const r = raw as any;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const ops: InstructionOp[] = [];
  for (const o of Array.isArray(r?.ops) ? r.ops : []) {
    if (!o || !ACTIONS.includes(o.action)) continue;
    const due = str(o.due);
    ops.push({
      action: o.action,
      task_id: Number.isInteger(o.task_id) ? o.task_id : null,
      project: str(o.project),
      title: str(o.title),
      assignee: str(o.assignee),
      due: due === "none" || (due && isValidDate(due)) ? due : null,
    });
  }
  return {
    is_instruction: r?.is_instruction === true || ops.length > 0,
    ops,
    note: str(r?.note),
    answer: str(r?.answer),
    choices: (Array.isArray(r?.choices) ? r.choices : []).map(str).filter((c: string | null) => c !== null)
      .slice(0, MAX_CHOICES),
  };
}

let client: Anthropic | null = null;

export async function interpretWithClaude(input: InstructionInput): Promise<Instruction> {
  client ??= new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });
  // 返信は受信から短時間で返す必要があるため、速いモデル・低い effort を既定にする
  const response = await client.beta.messages.create({
    model: optEnv("CLAUDE_INSTRUCTION_MODEL", "claude-haiku-5-5"),
    max_tokens: 8000,
    system: INSTRUCTION_SYSTEM_PROMPT,
    output_config: {
      effort: optEnv("CLAUDE_INSTRUCTION_EFFORT", "low") as "low" | "medium" | "high",
      format: { type: "json_schema", schema: INSTRUCTION_SCHEMA as unknown as Record<string, unknown> },
    },
    messages: [{ role: "user", content: buildInstructionPrompt(input) }],
  });
  if (response.stop_reason !== "end_turn") throw new Error(`instruction stop_reason: ${response.stop_reason}`);
  const text = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return parseInstruction(JSON.parse(text));
}
