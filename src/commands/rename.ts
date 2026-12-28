import { Notice, type TFile } from "obsidian";
import { keepLineEndings } from "../core/edits";
import type JobVaultPlugin from "../main";
import { ConfirmModal } from "../ui/modals";

const notes = (n: number) => `${n} note${n === 1 ? "" : "s"}`;

/** A status or property was renamed in the settings: offer to do the same in the notes that still have the old name. */
export async function offerRename({ app, store }: JobVaultPlugin, from: string, to: string, edit: (text: string) => string) {
  const files: TFile[] = [];
  const template = store.template();
  for (const file of new Set([...store.notes(), ...(template ? [template] : [])])) {
    const text = await app.vault.cachedRead(file);
    if (keepLineEndings(text, edit) !== text) files.push(file);
  }
  if (!files.length) return;
  new ConfirmModal(app, `Rename "${from}" to "${to}"?`, `${notes(files.length)} still use${files.length === 1 ? "s" : ""} "${from}".`, `Update ${notes(files.length)}`, async () => {
    for (const file of files) await app.vault.process(file, (t) => keepLineEndings(t, edit));
    new Notice(`JobVault: updated ${notes(files.length)}`);
  }).open();
}

/** The note name, or the folder pattern it takes its values from, was changed in the settings: offer to rename the notes, which are not found otherwise. */
export function offerNoteRename({ app, store }: JobVaultPlugin, old: { noteName: string } | { folderPattern: string }) {
  const moves = store.folders().flatMap((folder) => {
    const file = store.noteIn(folder, old);
    const to = `${store.root}/${folder}/${store.noteName(folder)}`;
    return file && !app.vault.getAbstractFileByPath(to) ? [{ file, to }] : [];
  });
  if (!moves.length) return;
  new ConfirmModal(app, "Rename the application notes?", `${notes(moves.length)} still use${moves.length === 1 ? "s" : ""} the old name and will not be found under the new one.`, `Rename ${notes(moves.length)}`, async () => {
    for (const { file, to } of moves) await app.fileManager.renameFile(file, to);
    new Notice(`JobVault: renamed ${notes(moves.length)}`);
  }).open();
}
