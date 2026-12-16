import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fillToday } from "./fill-cf-today.mjs";

const previous = {
  date: "2026-12-30",
  source: "Codeforces 123A",
  title: "A. Existing",
  link: "https://codeforces.com/contest/123/problem/A",
  hints: ["原有提示"],
};
const now = new Date("2026-12-31T15:59:59Z");
const candidate = { contestId: 123, index: "B", name: "Example", rating: 1500, tags: ["dp"] };

function fixture(context, items = [previous]) {
  const dataDir = mkdtempSync(join(tmpdir(), "xcpc-daily-cf-"));
  context.after(() => rmSync(dataDir, { recursive: true, force: true }));
  writeFileSync(join(dataDir, "2026-12.json"), JSON.stringify(items));
  return dataDir;
}

function response(problems) {
  return async () => Response.json({ status: "OK", result: { problems } });
}

test("排除 *special、未评级、越界和已收录题，无候选时不写文件", async (context) => {
  const dataDir = fixture(context);
  const fetchImpl = response([
    { ...candidate, tags: ["dp", "*special"] },
    { ...candidate, rating: undefined },
    { ...candidate, rating: 1499 },
    { ...candidate, rating: 2101 },
    { ...candidate, index: "A" },
  ]);
  await assert.rejects(fillToday({ dataDir, now, fetchImpl }), /没有符合条件/);
  assert.deepEqual(readdirSync(dataDir), ["2026-12.json"]);
  assert.equal(readFileSync(join(dataDir, "2026-12.json"), "utf8"), JSON.stringify([previous]));
});

test("1500 分可入选；按日期插入，保留原字段，重复运行不联网", async (context) => {
  const earlier = { ...previous, date: "2026-12-28", link: "https://qoj.ac/problem/42" };
  const dataDir = fixture(context, [earlier, previous]);
  const options = { dataDir, now: new Date("2026-12-29T04:00:00Z") };
  const { problem } = await fillToday({ ...options, fetchImpl: response([candidate]) });
  assert.deepEqual(problem, {
    date: "2026-12-29", source: "Codeforces 123B", title: "B. Example",
    link: "https://codeforces.com/problemset/problem/123/B", difficulty: "1500", tags: ["dp"],
  });
  const second = await fillToday({ ...options, fetchImpl: () => assert.fail("不应请求题库") });
  assert.deepEqual(second.problem, problem);
  const saved = JSON.parse(readFileSync(join(dataDir, "2026-12.json"), "utf8"));
  assert.deepEqual(saved, [earlier, problem, previous]);
});

test("北京时间跨年自动建月并更新索引；2100 分可入选，预览不落盘", async (context) => {
  const dataDir = fixture(context);
  const fetchImpl = response([{ ...candidate, rating: 2100 }]);
  const preview = await fillToday({ dataDir, fetchImpl, now, dryRun: true });
  assert.equal(preview.problem.date, "2026-12-31");
  assert.deepEqual(readdirSync(dataDir), ["2026-12.json"]);
  const { problem } = await fillToday({ dataDir, fetchImpl, now: new Date("2026-12-31T16:00:00Z") });
  assert.equal(problem.date, "2027-01-01");
  assert.equal(problem.difficulty, "2100");
  assert.deepEqual(JSON.parse(readFileSync(join(dataDir, "2027-01.json"), "utf8")), [problem]);
  assert.equal(JSON.parse(readFileSync(join(dataDir, "index.json"), "utf8")).count, 2);
});
