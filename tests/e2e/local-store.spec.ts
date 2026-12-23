import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import ts from "typescript";

// The recorder's IndexedDB code in a real browser, which unit tests don't have.
// It is served on an origin of its own, apart from the app and its database.

const ORIGIN = "http://local-store.test";
const SOURCE = path.join(import.meta.dirname, "../../src/lib/recording/indexedDb.ts");

type Store = typeof import("../../src/lib/recording/indexedDb");

async function open(page: Page) {
  const { outputText } = ts.transpileModule(readFileSync(SOURCE, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().endsWith("/store.js")
      ? route.fulfill({ contentType: "text/javascript", body: outputText })
      : route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto(`${ORIGIN}/`);
}

/** A database as version 2 of the app left it, with one chunk still to upload. */
function createVersion2(page: Page) {
  return page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("crab_lecture_db", 2);
        request.onupgradeneeded = () => request.result.createObjectStore("transcript_chunks", { keyPath: ["recordingId", "chunkIndex"] });
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("transcript_chunks", "readwrite");
          tx.objectStore("transcript_chunks").put({ recordingId: "old", chunkIndex: 0, text: "queued", startTime: 0, endTime: 4, status: "pending" });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
  );
}

test("upgrading from version 2 keeps the queued chunks", async ({ page }) => {
  await open(page);
  await createVersion2(page);

  const after = await page.evaluate(async () => {
    const store: Store = await import(`${location.origin}/store.js`);
    const chunks = await store.localChunkStore("old").pending();
    await store.localMarkStore("old").add(3);
    const [database] = await indexedDB.databases();
    return { chunks, marks: await store.localMarkStore("old").pending(), version: database.version };
  });

  expect(after).toEqual({ chunks: [{ chunk_index: 0, transcript: "queued", start_time: 0, end_time: 4 }], marks: [3], version: 3 });
});

test("marks are kept per recording, apart from its chunks", async ({ page }) => {
  await open(page);

  const result = await page.evaluate(async () => {
    const store: Store = await import(`${location.origin}/store.js`);
    const a = store.localMarkStore("a");
    const b = store.localMarkStore("b");
    await a.add(90);
    await a.add(5);
    await a.add(5); // the same second again
    await b.add(7);
    await store.localChunkStore("c").put({ chunk_index: 0, transcript: "words", start_time: 0, end_time: 1 });
    const ids = (await store.localRecordingIds()).sort();
    const queued = await a.pending();
    await a.remove([5, 1234]);
    const left = await a.pending();
    await store.localChunkStore("a").clear();
    const afterChunkClear = await a.pending();
    await a.clear();
    return { ids, queued, left, afterChunkClear, cleared: await a.pending(), other: await b.pending() };
  });

  expect(result).toEqual({ ids: ["a", "b", "c"], queued: [5, 90], left: [90], afterChunkClear: [90], cleared: [], other: [7] });
});

test("an older tab that holds the database is reported, not waited for", async ({ page }) => {
  await open(page);
  await createVersion2(page);

  const message = await page.evaluate(async () => {
    // As a tab that doesn't let go when a newer version asks.
    await new Promise((resolve) => (indexedDB.open("crab_lecture_db", 2).onsuccess = resolve));
    const store: Store = await import(`${location.origin}/store.js`);
    return store.localMarkStore("a").pending().then(
      () => "opened",
      (error: Error) => error.message,
    );
  });

  expect(message).toContain("older tab");
});
