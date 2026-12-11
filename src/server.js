#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { ClassMarkerClient, DEFAULT_BASE_URL } from "./client.js";

const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

export function buildServer(client) {
  const server = new McpServer({ name: "classmarker", version: "1.0.0" });

  const run = (fn) => async (args) => {
    try {
      const data = await fn(args);
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e.message }] };
    }
  };

  // ---------- Overview ----------
  server.registerTool(
    "list_groups_links_tests",
    {
      title: "List groups, links and tests",
      description:
        "List the ClassMarker groups and links this API key can access, with the tests assigned to each and their IDs (also access_list_id for links). Call this first to find IDs. Note: the ClassMarker API cannot create or edit tests themselves; tests are assembled on classmarker.com.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    run(() => client.listGroupsLinksTests())
  );

  // ---------- Results ----------
  server.registerTool(
    "get_recent_results",
    {
      title: "Get recent test results",
      description:
        "Fetch test results finished after a UNIX timestamp. scope='groups' for registered-user groups, 'links' for public/quiz links. Optionally narrow to one group/link and test (both IDs needed). Default window is the last 2 weeks; max 3 months back. Up to 200 results per call; if more_results_exist is true, call again with next_finished_after_timestamp. Rate limit: 30 API requests per hour per key.",
      inputSchema: {
        scope: z.enum(["groups", "links"]),
        group_or_link_id: z.number().int().optional().describe("group_id (scope=groups) or link_id (scope=links)"),
        test_id: z.number().int().optional(),
        finished_after_timestamp: z
          .number()
          .int()
          .optional()
          .describe("UNIX seconds. Omit for 2 weeks ago."),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    run((a) =>
      client.recentResults({
        scope: a.scope,
        groupOrLinkId: a.group_or_link_id,
        testId: a.test_id,
        finishedAfterTimestamp:
          a.finished_after_timestamp ?? Math.floor(Date.now() / 1000) - 14 * 24 * 3600,
        limit: a.limit,
      })
    )
  );

  // ---------- Questions ----------
  server.registerTool(
    "list_questions",
    {
      title: "List question bank",
      description: "List questions in the ClassMarker question bank, 200 per page.",
      inputSchema: { page: z.number().int().min(1).optional() },
      annotations: { readOnlyHint: true },
    },
    run((a) => client.listQuestions({ page: a.page }))
  );

  server.registerTool(
    "get_question",
    {
      title: "Get question",
      description: "Get one question from the question bank by ID.",
      inputSchema: { question_id: z.number().int() },
      annotations: { readOnlyHint: true },
    },
    run((a) => client.getQuestion(a.question_id))
  );

  const questionFields = {
    question_type: z.enum(["multiplechoice", "multipleresponse", "truefalse", "essay"]),
    question: z.string().min(1).describe("Question text (HTML allowed)"),
    category_id: z.number().int().describe("Category ID (see list_categories)"),
    points: z.number().min(0),
    options: z
      .array(z.string())
      .max(10)
      .optional()
      .describe(
        "Answer texts in order; they become options A, B, C... (max 10). For truefalse give ['True','False']. Not used for essay."
      ),
    correct_options: z
      .array(z.enum(LETTERS))
      .optional()
      .describe("Letters of correct options, e.g. ['B']. Exactly one for multiplechoice/truefalse."),
    random_answers: z.boolean().optional(),
    grade_style: z
      .enum(["partial_with_deduction", "partial_without_deduction", "off"])
      .optional()
      .describe("multipleresponse only"),
    correct_feedback: z.string().optional(),
    incorrect_feedback: z.string().optional(),
    verify_only: z
      .boolean()
      .optional()
      .describe("If true, ClassMarker validates the question without saving it."),
  };

  server.registerTool(
    "create_question",
    {
      title: "Create question",
      description:
        "Add a question to the question bank. Supported types: multiplechoice, multipleresponse, truefalse, essay. Use verify_only=true to validate first. Questions then need to be added to a test on classmarker.com.",
      inputSchema: questionFields,
    },
    run((a) => {
      const { verify_only, ...q } = a;
      return client.createQuestion(toApiQuestion(q), { verifyOnly: verify_only });
    })
  );

  server.registerTool(
    "update_question",
    {
      title: "Update question",
      description:
        "Replace an existing question (types multiplechoice, multipleresponse, truefalse, essay). Send the full question. Use get_question first to see current values.",
      inputSchema: { question_id: z.number().int(), ...questionFields },
      annotations: { idempotentHint: true },
    },
    run((a) => {
      const { question_id, verify_only, ...q } = a;
      return client.updateQuestion(question_id, toApiQuestion(q), { verifyOnly: verify_only });
    })
  );

  // ---------- Categories ----------
  server.registerTool(
    "list_categories",
    {
      title: "List categories",
      description: "List parent categories and their sub-categories (with IDs) used to organise questions.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    run(() => client.listCategories())
  );

  server.registerTool(
    "create_parent_category",
    {
      title: "Create parent category",
      description: "Create a new top-level (parent) question category.",
      inputSchema: { parent_category_name: z.string().min(1) },
    },
    run((a) => client.createParentCategory(a.parent_category_name))
  );

  server.registerTool(
    "rename_parent_category",
    {
      title: "Rename parent category",
      description: "Rename an existing parent category.",
      inputSchema: { parent_category_id: z.number().int(), parent_category_name: z.string().min(1) },
      annotations: { idempotentHint: true },
    },
    run((a) => client.renameParentCategory(a.parent_category_id, a.parent_category_name))
  );

  server.registerTool(
    "create_category",
    {
      title: "Create category",
      description: "Create a sub-category under a parent category.",
      inputSchema: { category_name: z.string().min(1), parent_category_id: z.number().int() },
    },
    run((a) => client.createCategory(a.category_name, a.parent_category_id))
  );

  server.registerTool(
    "update_category",
    {
      title: "Update category",
      description: "Rename a sub-category and/or move it to another parent category.",
      inputSchema: {
        category_id: z.number().int(),
        category_name: z.string().min(1),
        parent_category_id: z.number().int(),
      },
      annotations: { idempotentHint: true },
    },
    run((a) => client.updateCategory(a.category_id, a.category_name, a.parent_category_id))
  );

  // ---------- Access codes ----------
  const codesSchema = {
    access_list_id: z.number().int().describe("From list_groups_links_tests (links) or the ClassMarker website"),
    codes: z.array(z.string().min(1).max(255)).min(1).max(20000),
  };

  server.registerTool(
    "add_access_codes",
    {
      title: "Add access codes",
      description:
        "Add access codes (e.g. student IDs) to an access list so those students can start a link-based test. Sent in batches of 100. Max 20,000 codes per list.",
      inputSchema: codesSchema,
    },
    run((a) => client.addAccessCodes(a.access_list_id, a.codes))
  );

  server.registerTool(
    "remove_access_codes",
    {
      title: "Remove access codes",
      description: "Remove access codes from an access list. Sent in batches of 100.",
      inputSchema: codesSchema,
      annotations: { destructiveHint: true },
    },
    run((a) => client.removeAccessCodes(a.access_list_id, a.codes))
  );

  return server;
}

/** Convert the friendly tool input into ClassMarker's question JSON. */
export function toApiQuestion(q) {
  const out = {
    question_type: q.question_type,
    question: q.question,
    category_id: q.category_id,
    points: q.points,
  };
  for (const k of ["random_answers", "grade_style", "correct_feedback", "incorrect_feedback"]) {
    if (q[k] !== undefined) out[k] = q[k];
  }
  if (q.question_type !== "essay") {
    let opts = q.options;
    if (q.question_type === "truefalse" && (!opts || opts.length === 0)) opts = ["True", "False"];
    if (!opts || opts.length < 2) throw new Error(`${q.question_type} needs at least 2 options.`);
    if (!q.correct_options || q.correct_options.length === 0)
      throw new Error("correct_options is required (e.g. ['A']).");
    if (q.question_type !== "multipleresponse" && q.correct_options.length !== 1)
      throw new Error(`${q.question_type} must have exactly one correct option.`);
    for (const l of q.correct_options) {
      if (LETTERS.indexOf(l) >= opts.length) throw new Error(`Correct option ${l} does not exist.`);
    }
    out.options = Object.fromEntries(opts.map((text, i) => [LETTERS[i], { content: text }]));
    out.correct_options = q.correct_options;
  }
  return out;
}

async function main() {
  const client = new ClassMarkerClient({
    apiKey: process.env.CLASSMARKER_API_KEY,
    apiSecret: process.env.CLASSMARKER_API_SECRET,
    baseUrl: process.env.CLASSMARKER_BASE_URL || DEFAULT_BASE_URL,
  });
  await buildServer(client).connect(new StdioServerTransport());
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("server.js")) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
