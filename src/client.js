import { createHash } from "node:crypto";

export const DEFAULT_BASE_URL = "https://api.classmarker.com";

/**
 * ClassMarker request signature: lowercase hex SHA256 of
 * api_key + api_secret + timestamp (UNIX seconds).
 */
export function signature(apiKey, apiSecret, timestamp) {
  return createHash("sha256")
    .update(`${apiKey}${apiSecret}${timestamp}`)
    .digest("hex");
}

export class ClassMarkerError extends Error {
  constructor(message, { code, httpStatus, body } = {}) {
    super(message);
    this.name = "ClassMarkerError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.body = body;
  }
}

export class ClassMarkerClient {
  constructor({ apiKey, apiSecret, baseUrl = DEFAULT_BASE_URL, fetchImpl = fetch } = {}) {
    if (!apiKey || !apiSecret) {
      throw new Error(
        "Missing ClassMarker credentials. Set CLASSMARKER_API_KEY and CLASSMARKER_API_SECRET."
      );
    }
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetch = fetchImpl;
  }

  async request(method, path, { query = {}, body } = {}) {
    const timestamp = Math.floor(Date.now() / 1000);
    const url = new URL(this.baseUrl + path);
    url.searchParams.set("api_key", this.apiKey);
    url.searchParams.set("signature", signature(this.apiKey, this.apiSecret, timestamp));
    url.searchParams.set("timestamp", String(timestamp));
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }

    const init = { method, headers: { Accept: "application/json" } };
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    const res = await this.fetch(url, init);
    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new ClassMarkerError(
        `ClassMarker returned a non-JSON response (HTTP ${res.status}): ${text.slice(0, 300)}`,
        { httpStatus: res.status, body: text }
      );
    }

    if (data.status === "error" || !res.ok) {
      const err = data.error || data;
      const code = err.error_code || data.error_code;
      const msg = err.error_message || data.error_message || `HTTP ${res.status}`;
      let extra = "";
      const next = err.next_request_after || data.next_request_after;
      if (next) extra = ` Next request allowed after ${new Date(next * 1000).toISOString()}.`;
      throw new ClassMarkerError(`ClassMarker error${code ? ` [${code}]` : ""}: ${msg}.${extra}`, {
        code,
        httpStatus: res.status,
        body: data,
      });
    }
    return data;
  }

  // --- Account overview ---
  listGroupsLinksTests() {
    return this.request("GET", "/v1.json");
  }

  // --- Results ---
  recentResults({ scope, groupOrLinkId, testId, finishedAfterTimestamp, limit }) {
    if (scope !== "groups" && scope !== "links") throw new Error("scope must be 'groups' or 'links'");
    let path;
    if (groupOrLinkId !== undefined || testId !== undefined) {
      if (groupOrLinkId === undefined || testId === undefined) {
        throw new Error("Provide both the group/link id and test_id, or neither.");
      }
      path = `/v1/${scope}/${enc(groupOrLinkId)}/tests/${enc(testId)}/recent_results.json`;
    } else {
      path = `/v1/${scope}/recent_results.json`;
    }
    return this.request("GET", path, { query: { finishedAfterTimestamp, limit } });
  }

  // --- Questions ---
  listQuestions({ page } = {}) {
    return this.request("GET", "/v1/questions.json", { query: { page } });
  }
  getQuestion(questionId) {
    return this.request("GET", `/v1/questions/${enc(questionId)}.json`);
  }
  createQuestion(question, { verifyOnly } = {}) {
    return this.request("POST", "/v1/questions.json", {
      body: verifyOnly ? { ...question, verify_only: true } : question,
    });
  }
  updateQuestion(questionId, question, { verifyOnly } = {}) {
    return this.request("PUT", `/v1/questions/${enc(questionId)}.json`, {
      body: verifyOnly ? { ...question, verify_only: true } : question,
    });
  }

  // --- Categories ---
  listCategories() {
    return this.request("GET", "/v1/categories.json");
  }
  createParentCategory(name) {
    return this.request("POST", "/v1/categories/parent_category.json", {
      body: { parent_category_name: name },
    });
  }
  renameParentCategory(parentCategoryId, name) {
    return this.request("PUT", `/v1/categories/parent_category/${enc(parentCategoryId)}.json`, {
      body: { parent_category_name: name },
    });
  }
  createCategory(name, parentCategoryId) {
    return this.request("POST", "/v1/categories/category.json", {
      body: { category_name: name, parent_category_id: parentCategoryId },
    });
  }
  updateCategory(categoryId, name, parentCategoryId) {
    return this.request("PUT", `/v1/category/${enc(categoryId)}.json`, {
      body: { category_name: name, parent_category_id: parentCategoryId },
    });
  }

  // --- Access lists (max 100 codes per request; batched here) ---
  async addAccessCodes(accessListId, codes) {
    return this.#batchedCodes("POST", accessListId, codes);
  }
  async removeAccessCodes(accessListId, codes) {
    return this.#batchedCodes("DELETE", accessListId, codes);
  }
  async #batchedCodes(method, accessListId, codes) {
    const responses = [];
    for (let i = 0; i < codes.length; i += 100) {
      const batch = codes.slice(i, i + 100);
      responses.push(
        await this.request(method, `/v1/accesslists/${enc(accessListId)}.json`, { body: batch })
      );
    }
    return { batches: responses.length, total_codes: codes.length, responses };
  }
}

function enc(v) {
  return encodeURIComponent(String(v));
}
