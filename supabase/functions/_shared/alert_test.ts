import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.13";
import { describeFailure, formatAlert } from "./alert.ts";

Deno.test("describeFailure: 残高不足とキー無効はすぐ知らせる", () => {
  const credit = describeFailure(
    'Error: 400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}',
  );
  assert(credit.urgent);
  assertStringIncludes(credit.reason, "残高");
  assert(describeFailure("Error: 401 authentication_error invalid x-api-key").urgent);
  assertEquals(describeFailure("Error: 529 overloaded_error").urgent, false);
});

Deno.test("formatAlert: 理由・件数・対処を含む", () => {
  const text = formatAlert(describeFailure("credit balance is too low"), 52);
  assertStringIncludes(text, "52件");
  assertStringIncludes(text, "Plans & Billing");
});
