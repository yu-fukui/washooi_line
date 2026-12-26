import { assert, assertEquals } from "jsr:@std/assert@1.0.13";
import {
  buttonLabel,
  choiceButtons,
  MENU_BUTTONS,
  operation,
  statusButtons,
  tidyButtons,
  withButtons,
  withoutButtons,
} from "./quickreply.ts";

const labels = (buttons: { action: { label: string } }[]) => buttons.map((b) => b.action.label);

Deno.test("withButtons: 最後のメッセージにだけ付け、合うものがなければいつものボタンを出す", () => {
  const messages = withButtons([{ type: "text", text: "1" }, { type: "text", text: "2" }]);
  assertEquals(messages[0].quickReply, undefined);
  assertEquals(messages[1].quickReply.items, MENU_BUTTONS);
  assertEquals(withoutButtons(messages), [{ type: "text", text: "1" }, { type: "text", text: "2" }]);
});

Deno.test("withButtons: すでに付いているボタンは変えない", () => {
  const items = [operation("やめる", { action: "cancel" })];
  const once = withButtons([{ type: "text", text: "1" }], items);
  assertEquals(withButtons(once, MENU_BUTTONS)[0].quickReply.items, items);
});

Deno.test("tidyButtons: 重複と LINE の上限を超えるものを除き、13個までにする", () => {
  assertEquals(tidyButtons([...MENU_BUTTONS, ...MENU_BUTTONS]).length, MENU_BUTTONS.length);
  assertEquals(tidyButtons(Array.from({ length: 20 }, (_, i) => operation(`#${i}`, { task: i }))).length, 13);
  assertEquals(tidyButtons([operation("長い", { tasks: "1".repeat(301) })]), []);
});

Deno.test("buttonLabel: 20字に収め、絵文字を途中で切らない", () => {
  assertEquals(buttonLabel("あ".repeat(20)), "あ".repeat(20));
  assertEquals(buttonLabel("あ".repeat(21)), "あ".repeat(19) + "…");
  assertEquals(buttonLabel("あ".repeat(18) + "🎉🎉"), "あ".repeat(18) + "…");
});

Deno.test("statusButtons: 変わったタスクだけを取り消せる。何も変わらなければいつものボタン", () => {
  const undo = statusButtons("done", [12, 13])[0].action;
  assertEquals(undo.label, "完了を取り消す");
  assertEquals(new URLSearchParams(undo.data).get("tasks"), "12,13");
  assertEquals(statusButtons("done", []), MENU_BUTTONS);
});

Deno.test("choiceButtons: グループではボット宛てにして送り、番号や相づちだけのものは出さない", () => {
  const [button] = choiceButtons(["春翔のタスクだけ見せて"], true);
  assertEquals(button.action.text, "ボット、春翔のタスクだけ見せて");
  assertEquals(button.action.label, "春翔のタスクだけ見せて");
  assertEquals(choiceButtons(["一覧"], false)[0].action.text, "一覧");
  assertEquals(labels(choiceButtons(["はい", "1", "＃２", "エースに追加"], false)), ["エースに追加"]);
  assert(choiceButtons(["あ".repeat(30)], false)[0].action.text.length === 30);
});
