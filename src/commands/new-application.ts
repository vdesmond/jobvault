import { Notice, Setting, normalizePath } from "obsidian";
import { today } from "../core/dates";
import { defaultTemplate, newNote, setKey } from "../core/edits";
import { appendLog } from "../core/log";
import { fillPattern } from "../core/model";
import type JobVaultPlugin from "../main";
import { FormModal, textField } from "../ui/modals";

export async function openNewApplicationForm(plugin: JobVaultPlugin) {
  const { app, settings: s, store } = plugin;
  const jobs = await store.recent();
  const v = { company: "", role: "", location: "", country: "", url: "", from: "" };
  let preview: HTMLElement | null = null;
  const name = () => fillPattern(s.folderPattern, v);
  const update = () => preview?.setText(`${store.root}/${name()}/ (choose carefully: the folder name is meant to stay)`);

  new FormModal(app, "New application", (el) => {
    textField(el, "Company", "", (x) => { v.company = x; update(); }, { focus: true });
    textField(el, "Role", "", (x) => { v.role = x; update(); }, { desc: "Short form, used in the folder name" });
    textField(el, "Location", "", (x) => { v.location = x; update(); }, { placeholder: "City" });
    textField(el, "Country", "", (x) => (v.country = x));
    textField(el, "Listing URL", "", (x) => (v.url = x));
    if (s.copyFiles.length && jobs.length)
      new Setting(el)
        .setName("Copy files from")
        .setDesc(`${s.copyFiles.join(" + ")} from an earlier application, to tailor`)
        .addDropdown((d) => {
          d.addOption("", "None");
          for (const j of jobs) d.addOption(j.folder, j.folder);
          d.onChange((x) => (v.from = x));
        });
    preview = el.createDiv({ cls: "jobvault-muted" });
    update();
  }, "Create", async () => {
    if (!v.company.trim() || !v.role.trim()) throw new Error("company and role are required");
    if (/[\\/:*?"<>|#^[\]]/.test(name())) throw new Error("the folder name has a character Obsidian cannot use");
    const dir = normalizePath(`${store.root}/${name()}`);
    if (app.vault.getAbstractFileByPath(dir)) throw new Error("that folder already exists");

    let text = newNote(await readTemplate(plugin), today(), s);
    for (const key of ["company", "role", "location", "country", "url"] as const)
      if (v[key].trim()) text = setKey(text, s.properties[key], v[key].trim(), [s.properties.status]);
    await store.ensureFolder(dir);
    if (v.from) {
      const copied = await copyFiles(plugin, v.from, dir);
      if (copied.length) text = appendLog(text, s.logHeading, today(), `${copied.join(" + ")} copied from ${v.from}, to tailor`);
    }
    const file = await app.vault.create(`${dir}/${store.noteName(name())}`, text);
    await app.workspace.getLeaf(false).openFile(file);
  }).open();
}

async function readTemplate({ app, settings: s, store }: JobVaultPlugin): Promise<string> {
  const file = store.template();
  if (file) return app.vault.read(file);
  if (s.templatePath) new Notice(`JobVault: no template at ${s.templatePath}, used the built-in one`);
  return defaultTemplate(s);
}

/** Returns the files that existed. */
async function copyFiles({ app: { vault }, settings: s, store }: JobVaultPlugin, fromFolder: string, dir: string): Promise<string[]> {
  const copied: string[] = [];
  for (const name of s.copyFiles) {
    const from = normalizePath(`${store.root}/${fromFolder}/${name}`);
    const to = normalizePath(`${dir}/${name}`);
    const file = vault.getFileByPath(from);
    if (!file && !(await vault.adapter.exists(from))) continue;
    await store.ensureFolder(to.slice(0, to.lastIndexOf("/")));
    // Obsidian does not index every file (a Makefile, for example): those need the adapter.
    if (file) await vault.copy(file, to);
    else await vault.adapter.copy(from, to);
    copied.push(name);
  }
  return copied;
}
