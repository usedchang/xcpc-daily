import { renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { cfKeyFromLink, filterProblems, loadProblemSet, problemUrl } from "../src/data/cfProblems.js";
import { randomBelow } from "../src/data/cfRandom.js";
import { todayInBeijing } from "../src/utils/date.js";
import { buildIndexText, PROJECT_ROOT, scanDataDir } from "./data-index.mjs";

function formatMonth(items) {
  const records = items.map((item) => {
    const fields = Object.entries(item).map(([key, value]) => {
      const text = Array.isArray(value)
        ? `[${value.map((element) => JSON.stringify(element)).join(", ")}]`
        : JSON.stringify(value);
      return `  ${JSON.stringify(key)}: ${text}`;
    });
    return `{\n${fields.join(",\n")}\n}`;
  });
  return `[\n${records.join(",\n")}\n]\n`;
}

export async function fillToday({
  dataDir = join(PROJECT_ROOT, "data"),
  now = new Date(),
  dryRun = false,
  fetchImpl = (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(30000) }),
} = {}) {
  const date = todayInBeijing(now);
  const month = date.slice(0, 7);
  const findToday = (months) => months.get(month)?.find((item) => item.date === date);
  if (!dryRun) {
    const existing = findToday(scanDataDir(dataDir).byMonth);
    if (existing) return { status: "已有题目，跳过", problem: existing };
  }

  const { problems } = await loadProblemSet({ fetchImpl, storage: null });
  const { byMonth } = scanDataDir(dataDir);
  const existing = findToday(byMonth);
  if (existing && !dryRun) return { status: "已有题目，跳过", problem: existing };

  const excludeKeys = new Set([...byMonth.values()].flat().map((item) => cfKeyFromLink(item.link)));
  const pool = filterProblems(problems, { minRating: 1500, maxRating: 2100, excludeKeys }).filter(
    (problem) => !problem.tags.some((tag) => tag.trim().toLowerCase() === "*special")
  );
  if (!pool.length) throw new Error("没有符合条件且尚未收录的 CF 题目");
  const chosen = pool[randomBelow(pool.length)];
  const problem = {
    date,
    source: `Codeforces ${chosen.key}`,
    title: `${chosen.index}. ${chosen.name}`,
    link: problemUrl(chosen),
    difficulty: String(chosen.rating),
    tags: chosen.tags,
  };
  if (dryRun) return { status: existing ? "仅预览，今天已有题目" : "仅预览，未写入", problem };

  const items = [...(byMonth.get(month) || []), problem];
  items.sort((left, right) => left.date.localeCompare(right.date));
  const file = join(dataDir, `${month}.json`);
  const temp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, formatMonth(items), "utf8");
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
  writeFileSync(join(dataDir, "index.json"), buildIndexText(dataDir), "utf8");
  return { status: `已写入 data/${month}.json`, problem };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { "dry-run": { type: "boolean" } } });
    const { status, problem } = await fillToday({ dryRun: values["dry-run"] });
    console.log(`[daily:cf] ${problem.date} ${status}：${problem.title}（${problem.difficulty || "未评级"}）`);
    console.log(problem.link);
    if (problem.tags?.length) console.log(problem.tags.join(", "));
  } catch (error) {
    console.error(`[daily:cf] ${error.message}`);
    process.exitCode = 1;
  }
}
