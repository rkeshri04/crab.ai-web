import { expect, test, type Page } from "@playwright/test";
import { login, prepare } from "./support/app";
import { arrange, folderCard, folderOfRecording, heading, isTrashed, main, parentOfFolder, recordingCard, remove, row, sidebarOf, choose } from "./support/arrange";
import { ids } from "./support/data";
import { adminClient } from "./support/recording";

/** Deleting, restoring and deleting for good. Each test makes the items it deletes. */

// One at a time: emptying Trash takes everything this file's user has in it.
test.describe.configure({ mode: "default" });

const arrangeTara = () => arrange(ids.tara.anchor);
const trashList = (page: Page) => main(page).getByRole("list", { name: "Items in Trash" });
const trashItem = (page: Page, name: string) => trashList(page).getByRole("listitem").filter({ has: page.getByRole("button", { name: `Restore ${name}`, exact: true }) });
const restoreButton = (page: Page, name: string) => main(page).getByRole("button", { name: `Restore ${name}`, exact: true });
const notice = (page: Page) => main(page).getByRole("status");

async function openTrash(page: Page) {
  await sidebarOf(page).getByRole("link", { name: "Trash", exact: true }).click();
  await expect(page).toHaveURL("/trash");
  await expect(heading(page, "Trash")).toBeVisible();
}

test("a recording is deleted from its card and from the sidebar", async ({ page }) => {
  const data = await arrangeTara();
  const [folder, first, second] = ["Source", "From card", "From sidebar"].map(data.named);
  const folderId = await data.folder(folder);
  const firstId = await data.recording(first, folderId);
  const secondId = await data.recording(second, null);
  await login(page, "tara");

  await choose(main(page), first, "Delete");
  const dialog = page.getByRole("dialog", { name: `Delete ${first}?` });
  await expect(dialog).toContainText("It will move to Trash. You can restore it for 30 days.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await isTrashed("recordings", firstId)).toBe(false);

  await remove(main(page), first);
  await expect(recordingCard(page, first)).toHaveCount(0);
  await expect(page).toHaveURL("/");
  await remove(sidebarOf(page), second);
  await expect(row(sidebarOf(page), second)).toHaveCount(0);
  expect([await isTrashed("recordings", firstId), await isTrashed("recordings", secondId)]).toEqual([true, true]);

  await openTrash(page);
  await expect(trashItem(page, first)).toContainText(`Was in Home / ${folder}`);
  await expect(trashItem(page, first)).toContainText("30 days left");
  await expect(trashItem(page, second)).toContainText("Was in Home");
});

test("a folder is restored with everything in it", async ({ page }) => {
  const data = await arrangeTara();
  const [parent, folder, child, title] = ["Parent", "Restored", "Child", "Inside"].map(data.named);
  const parentId = await data.folder(parent);
  const folderId = await data.folder(folder, parentId);
  const childId = await data.folder(child, folderId);
  const recordingId = await data.recording(title, childId);
  await login(page, "tara");
  await page.goto(`/f/${parentId}`);
  await remove(main(page).getByRole("list", { name: "Folders" }), folder);

  await openTrash(page);
  await expect(trashItem(page, folder)).toContainText("1 folder · 1 rec.");
  // Only what was deleted is listed, not what went with it.
  await expect(restoreButton(page, child)).toHaveCount(0);
  await restoreButton(page, folder).click();
  await expect(notice(page)).toHaveText(`Restored “${folder}” to Home / ${parent}.`);
  await expect(restoreButton(page, folder)).toHaveCount(0);
  await expect(heading(page, "Trash")).toBeFocused();
  await expect(row(sidebarOf(page), folder)).toBeVisible();

  await page.goto(`/f/${childId}`);
  await expect(recordingCard(page, title)).toBeVisible();
  expect([await parentOfFolder(folderId), await folderOfRecording(recordingId)]).toEqual([parentId, childId]);
});

test("an item whose folder is also in Trash is restored above it", async ({ page }) => {
  const data = await arrangeTara();
  const [top, inner, title] = ["Top", "Inner", "Orphan"].map(data.named);
  const topId = await data.folder(top);
  const innerId = await data.folder(inner, topId);
  const recordingId = await data.recording(title, innerId);
  await login(page, "tara");
  await page.goto(`/f/${topId}`);
  await remove(main(page).getByRole("list", { name: "Folders" }), inner);
  await remove(sidebarOf(page), top);

  await openTrash(page);
  await restoreButton(page, inner).click();
  await expect(notice(page)).toHaveText(`Restored “${inner}” to Home.`);
  await expect(row(sidebarOf(page), inner)).toBeVisible();
  expect([await parentOfFolder(innerId), await folderOfRecording(recordingId)]).toEqual([null, innerId]);
});

test("a restored folder whose name was taken gets a number", async ({ page }) => {
  const data = await arrangeTara();
  const name = data.named("Twice");
  await data.trashed("folders", await data.folder(name));
  await data.folder(name);
  await login(page, "tara");
  await openTrash(page);

  await restoreButton(page, name).click();
  await expect(notice(page)).toHaveText(`Restored “${name}” as “${name} (2)” to Home.`);
  await expect(row(sidebarOf(page), `${name} (2)`)).toBeVisible();
});

test("restoring shows that it is working on the pressed row only, and works again after a failure", async ({ page }) => {
  const data = await arrangeTara();
  const [first, second] = ["Busy first", "Busy second"].map(data.named);
  const firstId = await data.folder(first);
  await data.trashed("folders", firstId);
  await data.trashed("folders", await data.folder(second));
  await login(page, "tara");
  await openTrash(page);

  // The first attempt can't reach the server.
  const actions: string[] = [];
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let fail = true;
  await page.route("**/trash", async (route) => {
    if (!("next-action" in route.request().headers())) return route.fallback();
    actions.push(route.request().url());
    if (fail) {
      fail = false;
      await held;
      return route.abort();
    }
    return route.fallback();
  });

  await restoreButton(page, first).click();
  const working = trashItem(page, first).getByRole("button", { name: `Restore ${first}`, exact: true });
  await expect(working).toBeDisabled();
  await expect(working).toHaveAttribute("aria-busy", "true");
  await expect(working).toContainText("Restoring…");
  // The other row is only disabled.
  await expect(restoreButton(page, second)).toBeDisabled();
  await expect(main(page).locator('[aria-busy="true"]')).toHaveCount(1);
  // Pressing again sends nothing.
  await working.click({ force: true });
  expect(actions).toHaveLength(1);

  release();
  await expect(main(page).getByRole("alert")).toBeVisible();
  await expect(restoreButton(page, first)).toBeEnabled();
  await expect(restoreButton(page, first)).not.toHaveAttribute("aria-busy", "true");

  await restoreButton(page, first).click();
  await expect(notice(page)).toHaveText(`Restored “${first}” to Home.`);
});

/** Puts a chunk of a recording into this browser, as an unsaved recording would. */
async function keepLocalChunk(page: Page, recordingId: string) {
  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("crab_lecture_db");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("transcript_chunks", "readwrite");
      tx.objectStore("transcript_chunks").put({ recordingId: id, chunkIndex: 0, text: "local", startTime: 0, endTime: 1, status: "synced" });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, recordingId);
}

const localChunks = (page: Page, recordingId: string) =>
  page.evaluate(
    (id) =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open("crab_lecture_db");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const count = db.transaction("transcript_chunks").objectStore("transcript_chunks").count(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]));
          count.onsuccess = () => {
            db.close();
            resolve(count.result);
          };
        };
      }),
    recordingId,
  );

test("deleting forever asks first, says what is lost, and clears this browser's copy", async ({ page }) => {
  const data = await arrangeTara();
  const [folder, title] = ["Forever", "Lost"].map(data.named);
  const folderId = await data.folder(folder);
  // Unfinished, so that recovery leaves its local copy alone.
  const recordingId = await data.recording(title, folderId, { status: "recording", updated_at: "2026-01-01T00:00:00Z" });
  await login(page, "tara");
  // The recovery check has run once the recording is offered.
  await expect(main(page).getByRole("list", { name: "Unfinished recordings" })).toContainText(title);
  await keepLocalChunk(page, recordingId);
  await remove(sidebarOf(page), folder);
  await openTrash(page);

  const trigger = main(page).getByRole("button", { name: `Delete ${folder} forever`, exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: `Delete ${folder} forever?` });
  await expect(dialog).toContainText("The folder, with 1 recording, will be deleted for good.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(trigger).toBeFocused();
  expect(await isTrashed("recordings", recordingId)).toBe(true);
  expect(await localChunks(page, recordingId)).toBe(1);

  await trigger.click();
  await dialog.getByRole("button", { name: "Delete forever" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toHaveCount(0);
  await expect(heading(page, "Trash")).toBeFocused();
  expect([await isTrashed("folders", folderId), await isTrashed("recordings", recordingId)]).toEqual([undefined, undefined]);
  await expect.poll(() => localChunks(page, recordingId)).toBe(0);
});

test("emptying Trash deletes everything in it", async ({ page }) => {
  const data = await arrangeTara();
  const [folder, title] = ["Emptied", "Emptied too"].map(data.named);
  const folderId = await data.folder(folder);
  const recordingId = await data.recording(title, null);
  await data.trashed("folders", folderId);
  await data.trashed("recordings", recordingId);
  await login(page, "tara");
  await openTrash(page);

  await main(page).getByRole("button", { name: "Empty Trash" }).click();
  const dialog = page.getByRole("dialog", { name: "Empty Trash?" });
  await expect(dialog).toContainText("will be deleted for good, with all transcripts and AI chats.");
  await dialog.getByRole("button", { name: "Empty Trash" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(main(page).getByText("Trash is empty.")).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Empty Trash" })).toHaveCount(0);
  expect([await isTrashed("folders", folderId), await isTrashed("recordings", recordingId)]).toEqual([undefined, undefined]);
});

test("deleting the open recording goes to its folder", async ({ page }) => {
  const data = await arrangeTara();
  const [folder, title] = ["Holder", "Open one"].map(data.named);
  const folderId = await data.folder(folder);
  const id = await data.recording(title, folderId);
  await login(page, "tara");
  await page.goto(`/r/${id}`);

  await remove(sidebarOf(page), title);
  await expect(page).toHaveURL(`/f/${folderId}`);
  await expect(heading(page, folder)).toBeVisible();
  await expect(main(page).getByText("This folder is empty.")).toBeVisible();
});

test("what is deleted while Trash is open, or before going back to it, is listed", async ({ page }) => {
  const data = await arrangeTara();
  const [first, second] = ["While open", "Before back"].map(data.named);
  await data.recording(first, null);
  await data.recording(second, null);
  await login(page, "tara");
  await openTrash(page);

  await remove(sidebarOf(page), first);
  await expect(restoreButton(page, first)).toBeVisible();

  await sidebarOf(page).getByRole("link", { name: "Home", exact: true }).click();
  await remove(main(page), second);
  await page.goBack();
  await expect(page).toHaveURL("/trash");
  await expect(restoreButton(page, second)).toBeVisible();
});

test("a recording in progress can't be deleted, alone or inside a folder", async ({ page }) => {
  const data = await arrangeTara();
  const [folder, title] = ["Busy", "Live"].map(data.named);
  const folderId = await data.folder(folder);
  const id = await data.recording(title, folderId, { status: "recording" });
  await login(page, "tara");

  for (const name of [title, folder]) {
    await choose(sidebarOf(page), name, "Delete");
    const dialog = page.getByRole("dialog", { name: `Delete ${name}?` });
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText("A recording is still in progress. Stop it, or try again in a few minutes.");
    await dialog.getByRole("button", { name: "Cancel" }).click();
  }
  expect([await isTrashed("folders", folderId), await isTrashed("recordings", id)]).toEqual([false, false]);
  // Left finished, so that no later test finds it live.
  await adminClient().from("recordings").update({ status: "ready" }).eq("id", id).throwOnError();
});

test("an entry restored elsewhere is reported, and leaves the list", async ({ page }) => {
  const data = await arrangeTara();
  const name = data.named("Elsewhere");
  const id = await data.folder(name);
  await data.trashed("folders", id);
  await login(page, "tara");
  await openTrash(page);

  await adminClient().from("folders").update({ deleted_at: null, deleted_with: null }).eq("id", id).throwOnError();
  await restoreButton(page, name).click();
  await expect(main(page).getByRole("alert")).toContainText("That item is no longer in Trash.");
  await expect(restoreButton(page, name)).toHaveCount(0);
});

test("a deleted item's address is not found", async ({ page }) => {
  const data = await arrangeTara();
  const [folder, title] = ["Hidden", "Hidden note"].map(data.named);
  const folderId = await data.folder(folder);
  const recordingId = await data.recording(title, null);
  await data.trashed("folders", folderId);
  await data.trashed("recordings", recordingId);
  await login(page, "tara");

  for (const path of [`/f/${folderId}`, `/r/${recordingId}`]) {
    await page.goto(path);
    await expect(page.getByText("Oops! Page not found")).toBeVisible();
  }
});

test("another user's Trash is not shown", async ({ page }) => {
  await login(page, "tara");
  await openTrash(page);
  await expect(main(page).getByText("Old drafts")).toHaveCount(0);
  await expect(main(page).getByText("Practice take")).toHaveCount(0);
});

test("a logged-out visitor is sent away from Trash", async ({ page }) => {
  await prepare(page);
  await page.goto("/trash");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toBeVisible();
});

test("a folder in Trash is not on the dashboard", async ({ page }) => {
  const data = await arrangeTara();
  const name = data.named("Invisible");
  await data.trashed("folders", await data.folder(name));
  await login(page, "tara");
  await expect(folderCard(page, "Anchor")).toBeVisible();
  await expect(folderCard(page, name)).toHaveCount(0);
});
