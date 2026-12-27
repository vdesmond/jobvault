import { Notice, normalizePath } from "obsidian";
import { agentInstructions, withInstructions } from "../core/agent";
import type JobVaultPlugin from "../main";
import { showError } from "../ui/modals";

export async function writeAgentInstructions({ app, settings, store }: JobVaultPlugin) {
  try {
    const path = normalizePath(`${store.root}/AGENTS.md`);
    const text = agentInstructions(settings);
    const file = app.vault.getFileByPath(path);
    if (file) await app.vault.process(file, (t) => withInstructions(t, text));
    else {
      await store.ensureFolder(store.root);
      await app.vault.create(path, withInstructions("", text));
    }
    new Notice(`JobVault: wrote ${path}`);
  } catch (e) {
    showError(e);
  }
}
