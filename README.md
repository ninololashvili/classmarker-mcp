# ClassMarker MCP server

Lets Claude (Claude Desktop, Claude Code) work with your [ClassMarker](https://www.classmarker.com) account through the official [ClassMarker API](https://www.classmarker.com/online-testing/api/developers/).

> **Important limit:** the ClassMarker API **cannot create or edit tests (exams)**. Claude can build and maintain your question bank, categories and access codes, and read results. You then assemble tests from those questions on classmarker.com.

## Tools

| Area | Tool | What it does |
|---|---|---|
| Overview | `list_groups_links_tests` | Groups, links and assigned tests with their IDs |
| Results | `get_recent_results` | Results by group or link, optionally for one test |
| Questions | `list_questions`, `get_question` | Read the question bank (200 per page) |
| | `create_question`, `update_question` | Multiple choice, multiple response, true/false, essay. `verify_only` validates without saving |
| Categories | `list_categories` | Parent categories and sub-categories |
| | `create_parent_category`, `rename_parent_category` | |
| | `create_category`, `update_category` | |
| Access codes | `add_access_codes`, `remove_access_codes` | Sent in batches of 100, up to 20,000 per list |

Free text, grammar and matching questions can be read but not created or edited (an API limit).

**Rate limit:** ClassMarker allows 30 API requests per hour per API key (access-code calls are not counted).

## Easiest: one-click Claude Desktop extension (no Node.js install)

1. Download `classmarker.mcpb` (build it with `npm run pack`, or use a copy you were given).
2. Double-click it, or drag it into Claude Desktop's **Settings → Extensions**.
3. Click **Install** and paste your ClassMarker **API key** and **API secret** when asked. Claude Desktop stores them securely and runs the server with its built-in Node.js.

The manual setup below is only needed for Claude Code or if you prefer editing the config yourself.

## 1. Get your API key and secret

Sign in to classmarker.com as the account owner or an admin and open the API keys page in your account settings (up to three keys per account). Give the key access to the groups and links you want Claude to see. Copy both the **API key** and the **API secret**.

Never commit them to git. This repo only reads them from environment variables.

## 2. Install

Needs [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/ninololashvili/classmarker-mcp.git
cd classmarker-mcp
npm install
npm test        # optional: runs against a local fake API
```

## 3. Connect to Claude

### Claude Desktop

Open **Settings → Developer → Edit Config** and add (use the full path to your clone; on Windows write it like `C:\\Users\\you\\classmarker-mcp\\src\\server.js`):

```json
{
  "mcpServers": {
    "classmarker": {
      "command": "node",
      "args": ["/full/path/to/classmarker-mcp/src/server.js"],
      "env": {
        "CLASSMARKER_API_KEY": "your-api-key",
        "CLASSMARKER_API_SECRET": "your-api-secret"
      }
    }
  }
}
```

Restart Claude Desktop. "classmarker" should appear in the tools (connectors) menu.

### Claude Code

```bash
claude mcp add classmarker \
  -e CLASSMARKER_API_KEY=your-api-key \
  -e CLASSMARKER_API_SECRET=your-api-secret \
  -- node /full/path/to/classmarker-mcp/src/server.js
```

Or, inside this repo, export the two variables in your shell and use the included `.mcp.json`, which reads `${CLASSMARKER_API_KEY}` and `${CLASSMARKER_API_SECRET}` from the environment.

## 4. Try it

- "List my ClassMarker groups and tests."
- "Create a parent category 'Databases' and a sub-category 'SQL basics'."
- "Write 10 multiple-choice questions on SQL joins in the 'SQL basics' category. Verify them first, then save."
- "Show results for test 12345 in group 678 from the last week and summarise the average score."
- "Add these student IDs as access codes to access list 4321: ..."

---

## ქართულად: მოკლე ინსტრუქცია

**უმარტივესი გზა:** ორჯერ დააჭირეთ `classmarker.mcpb` ფაილს (ან ჩააგდეთ Claude Desktop-ის Settings → Extensions-ში), დააჭირეთ Install და ჩაწერეთ API key და secret. Node.js-ის დაყენება საჭირო არ არის.

ხელით დაყენება:

1. classmarker.com-ზე, ანგარიშის პარამეტრებში, API keys გვერდზე შექმენით გასაღები და დააკოპირეთ **API key** და **API secret**.
2. დააყენეთ [Node.js](https://nodejs.org) (18+), შემდეგ ტერმინალში: `git clone …`, `cd classmarker-mcp`, `npm install`.
3. Claude Desktop-ში: **Settings → Developer → Edit Config**, ჩასვით ზემოთ მოცემული JSON თქვენი გასაღებით და სრული მისამართით, და გადატვირთეთ Claude.
4. ჰკითხეთ Claude-ს: „მაჩვენე ჩემი ClassMarker-ის ჯგუფები და ტესტები“.

**შეზღუდვა:** ClassMarker-ის API ტესტს ვერ ქმნის. Claude ქმნის და ასწორებს კითხვებს, კატეგორიებს და წვდომის კოდებს, კითხულობს შედეგებს. ტესტს კითხვებიდან თავად აწყობთ classmarker.com-ზე. გასაღები არასდროს ატვირთოთ GitHub-ზე.
