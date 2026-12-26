import { assert, assertEquals } from "jsr:@std/assert@1.0.13";
import { buildInstructionPrompt, parseInstruction } from "./instruction.ts";

Deno.test("parseInstruction: 正しい操作を読み取り、崩れた要素は捨てる", () => {
  const result = parseInstruction({
    is_instruction: true,
    ops: [
      {
        action: "approve",
        task_id: 1,
        project: null,
        title: "撮影（10/16・時間未定）",
        assignee: null,
        due: "2026-10-16",
      },
      { action: "complete", task_id: 2, project: null, title: null, assignee: null, due: null },
      { action: "update", task_id: 3, project: null, title: " ", assignee: null, due: "none" },
      { action: "update", task_id: 4, project: null, title: null, assignee: null, due: "16日" },
      { action: "explode", task_id: 5 },
      null,
    ],
    note: "",
  });
  assertEquals(result.ops.length, 4);
  assertEquals(result.ops[0].due, "2026-10-16");
  assertEquals(result.ops[2].title, null);
  assertEquals(result.ops[2].due, "none");
  assertEquals(result.ops[3].due, null);
  assertEquals(result.note, null);
});

Deno.test("parseInstruction: 雑談は指示ではない", () => {
  const result = parseInstruction({ is_instruction: false, ops: [], note: null });
  assert(!result.is_instruction);
  assertEquals(result.ops, []);
});

Deno.test("buildInstructionPrompt: 状態・案件・メッセージを含める", () => {
  const prompt = buildInstructionPrompt({
    today: "2026-10-10",
    projects: ["ミーシェ様", "エース"],
    tasks: [
      {
        id: 1,
        status: "candidate",
        projectName: "ミーシェ様",
        title: "次回撮影の日程調整",
        assignee: "小西",
        due: null,
      },
      { id: 2, status: "done", projectName: "ミーシェ様", title: "データ共有", assignee: null, due: null },
    ],
    text: "1，16日で時間未定",
  });
  assert(prompt.includes("今日: 2026-10-10(土)"));
  assert(prompt.includes("task_id=1 [候補] [ミーシェ様] 次回撮影の日程調整"));
  assert(prompt.includes("task_id=2 [完了] "));
  assert(prompt.endsWith("1，16日で時間未定"));
});

Deno.test("parseInstruction: 案件の作成・名前変更・タスクの移動を読み取る", () => {
  const result = parseInstruction({
    is_instruction: true,
    ops: [
      { action: "create_project", task_id: null, project: "ヤマモト", title: null, assignee: null, due: null },
      { action: "move", task_id: 40, project: "ヤマモト", title: null, assignee: null, due: null },
      { action: "rename_project", task_id: null, project: "社内", title: "ヤマモト", assignee: null, due: null },
    ],
    note: null,
  });
  assertEquals(result.ops.map((o) => o.action), ["create_project", "move", "rename_project"]);
  assertEquals(result.ops[1].task_id, 40);
  assertEquals(result.ops[2].title, "ヤマモト");
});

Deno.test("parseInstruction: 質問への答えは指示でなくても受け取る", () => {
  const result = parseInstruction({ is_instruction: false, ops: [], note: null, answer: "今週の締切は2件です。" });
  assert(!result.is_instruction);
  assertEquals(result.answer, "今週の締切は2件です。");
  assertEquals(parseInstruction({ is_instruction: false, ops: [], note: null, answer: " " }).answer, null);
});

Deno.test("buildInstructionPrompt: 最近の会話を古い順に含める", () => {
  const prompt = buildInstructionPrompt({
    today: "2026-12-17",
    projects: [],
    tasks: [],
    history: [
      { speaker: "user", name: "小西", text: "ミーシェの撮影、\n来週にずれそう", sentAt: "2026-12-17T00:05:00Z" },
      { speaker: "bot", name: "ボット", text: "了解しました", sentAt: "2026-12-17T00:06:00Z" },
    ],
    text: "さっきの件、タスクにしておいて",
  });
  assert(prompt.includes("## 最近の会話（古い順）"));
  assert(prompt.includes("- 12/17 9:05 小西: ミーシェの撮影、 / 来週にずれそう"));
  assert(prompt.indexOf("小西:") < prompt.indexOf("ボット:"));
  assert(prompt.endsWith("さっきの件、タスクにしておいて"));
});

Deno.test("buildInstructionPrompt: ボット宛ての発言だけに「ボット宛て」を付ける", () => {
  const base = { today: "2026-12-26", projects: [], tasks: [], text: "今週の締切は？" };
  assert(buildInstructionPrompt({ ...base, addressed: true }).includes("## 管理者からのメッセージ（ボット宛て）"));
  assert(!buildInstructionPrompt(base).includes("ボット宛て"));
});

Deno.test("buildInstructionPrompt: なくした案件は案件一覧と分けて渡す", () => {
  const base = { today: "2026-12-26", projects: ["ヤマモト"], tasks: [], text: "小西の案件を戻して" };
  const prompt = buildInstructionPrompt({ ...base, archivedProjects: ["小西"] });
  assert(prompt.includes("## 案件\nヤマモト\n"));
  assert(prompt.includes("## なくした案件\n小西"));
  assert(!buildInstructionPrompt({ ...base, archivedProjects: [] }).includes("なくした案件"));
});

Deno.test("parseInstruction: 案件をなくす・戻すを読み取る", () => {
  const op = { task_id: null, title: null, assignee: null, due: null };
  const result = parseInstruction({
    is_instruction: true,
    ops: [{ ...op, action: "archive_project", project: "小西" }, { ...op, action: "restore_project", project: "小西" }],
    note: null,
    answer: null,
  });
  assertEquals(result.ops.map((o) => [o.action, o.project]), [["archive_project", "小西"], [
    "restore_project",
    "小西",
  ]]);
});

Deno.test("parseInstruction: ボタンの候補は空や文字以外を除いて4つまで", () => {
  const base = { is_instruction: false, ops: [], note: null, answer: "3件です" };
  assertEquals(parseInstruction({ ...base, choices: ["a", " ", 1, "b", "c", "d", "e"] }).choices, ["a", "b", "c", "d"]);
  assertEquals(parseInstruction(base).choices, []);
});
