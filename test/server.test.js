import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { signature, ClassMarkerClient } from "../src/client.js";
import { toApiQuestion } from "../src/server.js";
import { startMock, KEY, SECRET } from "./mock-api.js";

let mock, mcp;

before(async () => {
  mock = await startMock();
  mcp = new Client({ name: "test", version: "0" });
  await mcp.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("../src/server.js", import.meta.url))],
      env: { CLASSMARKER_API_KEY: KEY, CLASSMARKER_API_SECRET: SECRET, CLASSMARKER_BASE_URL: mock.url },
    })
  );
});
after(async () => {
  await mcp?.close();
  mock?.close();
});

const call = async (name, args = {}) => {
  mock.requests.length = 0;
  const r = await mcp.callTool({ name, arguments: args });
  return { r, reqs: [...mock.requests] };
};

test("signature matches ClassMarker's documented test vector", () => {
  assert.equal(
    signature("FHBSvPJl4hUSNyyPGxj56ihJyIRoxp1U", "AMrajbsvsoU7D2276YkRhqXO0hHgMDicxJdXMtVF", 1762783200),
    "3121ce3cec81a4bba3a05488318767b0a2c922f10e18e4aa64aefb4d02aee2cc"
  );
});

test("client refuses to start without credentials", () => {
  assert.throws(() => new ClassMarkerClient({}), /CLASSMARKER_API_KEY/);
});

test("exposes all 13 tools", async () => {
  const { tools } = await mcp.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "add_access_codes", "create_category", "create_parent_category", "create_question",
    "get_question", "get_recent_results", "list_categories", "list_groups_links_tests",
    "list_questions", "remove_access_codes", "rename_parent_category", "update_category",
    "update_question",
  ]);
});

test("read-only endpoints hit the right paths", async () => {
  const cases = [
    ["list_groups_links_tests", {}, "GET", "/v1.json"],
    ["list_questions", { page: 2 }, "GET", "/v1/questions.json"],
    ["get_question", { question_id: 5 }, "GET", "/v1/questions/5.json"],
    ["list_categories", {}, "GET", "/v1/categories.json"],
    ["get_recent_results", { scope: "groups" }, "GET", "/v1/groups/recent_results.json"],
    ["get_recent_results", { scope: "links", group_or_link_id: 7, test_id: 8, limit: 50 }, "GET", "/v1/links/7/tests/8/recent_results.json"],
  ];
  for (const [name, args, method, path] of cases) {
    const { r, reqs } = await call(name, args);
    assert.ok(!r.isError, `${name}: ${r.content[0].text}`);
    assert.equal(reqs[0].method, method);
    assert.equal(reqs[0].path, path);
  }
});

test("recent results sends a default finishedAfterTimestamp ~2 weeks ago", async () => {
  const { reqs } = await call("get_recent_results", { scope: "groups" });
  const age = Date.now() / 1000 - Number(reqs[0].query.finishedAfterTimestamp);
  assert.ok(Math.abs(age - 14 * 86400) < 60);
});

test("recent results with only one of group/test id is rejected", async () => {
  const { r, reqs } = await call("get_recent_results", { scope: "groups", test_id: 3 });
  assert.ok(r.isError);
  assert.equal(reqs.length, 0);
});

test("create_question converts options into ClassMarker format", async () => {
  const { r, reqs } = await call("create_question", {
    question_type: "multiplechoice", question: "2+2?", category_id: 1, points: 1,
    options: ["3", "4", "5"], correct_options: ["B"], verify_only: true,
  });
  assert.ok(!r.isError, r.content[0].text);
  assert.equal(reqs[0].method, "POST");
  assert.equal(reqs[0].path, "/v1/questions.json");
  assert.deepEqual(reqs[0].body, {
    question_type: "multiplechoice", question: "2+2?", category_id: 1, points: 1,
    options: { A: { content: "3" }, B: { content: "4" }, C: { content: "5" } },
    correct_options: ["B"], verify_only: true,
  });
});

test("update_question uses PUT on the question path", async () => {
  const { reqs } = await call("update_question", {
    question_id: 42, question_type: "essay", question: "Explain.", category_id: 1, points: 5,
  });
  assert.equal(reqs[0].method, "PUT");
  assert.equal(reqs[0].path, "/v1/questions/42.json");
  assert.equal(reqs[0].body.options, undefined);
});

test("question validation", () => {
  assert.deepEqual(
    toApiQuestion({ question_type: "truefalse", question: "Q", category_id: 1, points: 1, correct_options: ["A"] }).options,
    { A: { content: "True" }, B: { content: "False" } }
  );
  assert.throws(() => toApiQuestion({ question_type: "multiplechoice", question: "Q", category_id: 1, points: 1, options: ["a", "b"], correct_options: ["A", "B"] }), /exactly one/);
  assert.throws(() => toApiQuestion({ question_type: "multipleresponse", question: "Q", category_id: 1, points: 1, options: ["a", "b"], correct_options: ["C"] }), /does not exist/);
});

test("category tools", async () => {
  const cases = [
    ["create_parent_category", { parent_category_name: "Math" }, "POST", "/v1/categories/parent_category.json", { parent_category_name: "Math" }],
    ["rename_parent_category", { parent_category_id: 3, parent_category_name: "Maths" }, "PUT", "/v1/categories/parent_category/3.json", { parent_category_name: "Maths" }],
    ["create_category", { category_name: "Algebra", parent_category_id: 3 }, "POST", "/v1/categories/category.json", { category_name: "Algebra", parent_category_id: 3 }],
    ["update_category", { category_id: 9, category_name: "Algebra I", parent_category_id: 3 }, "PUT", "/v1/category/9.json", { category_name: "Algebra I", parent_category_id: 3 }],
  ];
  for (const [name, args, method, path, body] of cases) {
    const { reqs } = await call(name, args);
    assert.equal(reqs[0].method, method);
    assert.equal(reqs[0].path, path);
    assert.deepEqual(reqs[0].body, body);
  }
});

test("access codes are batched by 100", async () => {
  const codes = Array.from({ length: 250 }, (_, i) => `S${i}`);
  const { r, reqs } = await call("add_access_codes", { access_list_id: 11, codes });
  assert.ok(!r.isError);
  assert.equal(reqs.length, 3);
  assert.deepEqual(reqs.map((x) => x.body.length), [100, 100, 50]);
  assert.ok(reqs.every((x) => x.method === "POST" && x.path === "/v1/accesslists/11.json"));

  const del = await call("remove_access_codes", { access_list_id: 11, codes: ["S1"] });
  assert.equal(del.reqs[0].method, "DELETE");
  assert.deepEqual(del.reqs[0].body, ["S1"]);
});

test("API errors come back as readable tool errors", async () => {
  const { r } = await call("get_question", { question_id: 999 });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /rateLimitExceeded/);
  assert.match(r.content[0].text, /Next request allowed after/);
});
