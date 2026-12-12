#!/usr/bin/env node
/**
 * Adds one lecture to the routing evaluation's library (see README.md):
 *
 *   node tests/routing-eval/add-lecture.mjs transcript.txt --title "Cellular respiration" --date 2026-10-05 \
 *     [--language en|ja] [--folder Biology/Year1] [--minutes 75] [--summary summary.md] [--name bio-07] [--force]
 *
 * It copies the transcript to cases/library/<name>.txt and writes <name>.json beside it.
 * Without --name, the name is made from the title.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const LIBRARY = path.join(import.meta.dirname, "cases", "library");

function fail(message) {
  console.error(`add-lecture: ${message}`);
  process.exit(1);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    title: { type: "string" },
    date: { type: "string" },
    language: { type: "string", default: "en" },
    folder: { type: "string", default: "" },
    minutes: { type: "string" },
    summary: { type: "string" },
    name: { type: "string" },
    force: { type: "boolean", default: false },
  },
});

const [transcriptFile] = positionals;
if (positionals.length !== 1) fail("give the transcript file as the one argument.");
if (!values.title?.trim()) fail("--title is required.");
if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date ?? "") || Number.isNaN(Date.parse(values.date))) fail("--date must be YYYY-MM-DD.");
if (!["en", "ja"].includes(values.language)) fail("--language must be en or ja.");

const minutes = values.minutes === undefined ? undefined : Number(values.minutes);
if (minutes !== undefined && !(minutes > 0)) fail("--minutes must be a positive number.");

const name =
  values.name ??
  values.title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
// Questions refer to a lecture by this name, and it becomes a file name.
if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) fail(`the name "${name}" must be lowercase letters, digits and hyphens; give one with --name.`);

const transcript = readFileSync(transcriptFile, "utf8").trim();
if (!transcript) fail(`${transcriptFile} is empty.`);

const files = {
  txt: path.join(LIBRARY, `${name}.txt`),
  json: path.join(LIBRARY, `${name}.json`),
  summary: path.join(LIBRARY, `${name}.summary.md`),
};
if (!values.force && Object.values(files).some(existsSync)) fail(`${name} is already in the library; use --force to replace it.`);

mkdirSync(LIBRARY, { recursive: true });
writeFileSync(files.txt, `${transcript}\n`);
writeFileSync(
  files.json,
  `${JSON.stringify(
    {
      title: values.title.trim(),
      folder: values.folder.split("/").map((f) => f.trim()).filter(Boolean),
      date: values.date,
      language: values.language,
      ...(minutes === undefined ? {} : { minutes }),
    },
    null,
    2,
  )}\n`,
);
if (values.summary) writeFileSync(files.summary, `${readFileSync(values.summary, "utf8").trim()}\n`);

console.log(`Added "${name}" (${Array.from(transcript).length} characters) to ${LIBRARY}`);
