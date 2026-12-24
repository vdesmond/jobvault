# JobVault

An Obsidian plugin for a job search kept as plain notes: one folder per application, one note per folder with the status in its properties and a dated log at the bottom. JobVault draws a live Sankey diagram of where every application went, and adds a few commands so updating a status or booking an interview is one step instead of three edits.

![The application flow, hovering an outcome](docs/hover.png)

## The flow

Click the ribbon icon or run **Open application flow**: the diagram opens in its own tab, like the graph view, and fills it. The tab header has two buttons, **New application** and **Stale applications**.

Every application with an applied date follows a path through the stages it reached:

**Applied → OA → Interview → Offer → outcome**

skipping the stages it never had, and branches off where it stopped: rejected or ghosted straight after applying, after interviews, or after an offer (*Offer → Declined*). The stages and outcomes are [yours to define](#stages-and-outcomes). Applications still open end in **Waiting**, **In progress** or **Open**.

- **Hover** a node or a band: the applications in it, with a hint (rounds done or the next interview, days waiting, offer date). For a small outcome group it also shows the log line that explains the outcome, such as the rejection email.
- **Hovering** lights up the whole path of those applications.
- **Click** opens the note, or a menu when there are several.

The diagram redraws by itself whenever an application note changes. There is nothing to regenerate.

To put the diagram inside a note as well, add an empty code block:

````markdown
```jobvault-flow
```
````

## How a note looks

```
current-jobs/
  Acme Radio - Firmware Intern (Lyon)/
    job description.md
    resume/…
```

```markdown
---
company: Acme Radio
role: Firmware Intern
status: interview
applied: 2026-11-10
offered:
interview_1: 2026-12-07T11:30:00
interview_2: 2026-12-16T10:00:00
meeting: "https://…"
prep: true
url: "https://…"
---

The listing text…

## Log

- 2026-11-10 applied
- 2026-12-07 hiring manager screen
- 2026-12-16 two technical interviews
```

Rules the plugin relies on:

- An application **reached a stage** if the stage's property is set (`offered`, any `interview_N`, …) or its status is that stage's right now. Keep the property when the status moves on.
- Only applications with an `applied` date are drawn.
- The **log** is a list of `- YYYY-MM-DD text` lines under its heading, and that heading is the last section of the note: commands append there.

Folder names, the note name, the log heading, the stages with their statuses and properties, and the outcomes are settings. The other property names (`company`, `role`, `url`, …) are fixed.

## Commands

All of them act on the application of the note you have open, or ask you to pick one.

| Command | What it does |
| --- | --- |
| **Update status** | Sets the status and appends a dated log line (your note, or "status → x"). The first time an application reaches a stage, it also fills that stage's date (for a stage with rounds, only if you ask). |
| **Add interview** | Fills the next free `interview_N` with the date and time, the meeting link, sets the status to interview (unless it is already at a later stage), creates an interview prep note and appends a log line. Works for any stage with rounds, such as an OA. |
| **New application** | Creates the folder (named from a pattern you can preview) and the note from your template, and can copy files such as a résumé from an earlier application to tailor. |
| **Stale applications** | Lists applications still at the first stage with no log activity for 30 days (configurable), each with *Open* and *Mark ghosted* buttons. |
| **Open application flow** | Opens the diagram in its own tab, or switches to it. Also on the ribbon. |

The same actions are on the right-click menu of an application folder (or any file in it) in the file explorer, and **New application** on the applications folder itself. When the open note belongs to an application, the status bar shows its status, with the next interview date if there is one; click it to update the status.

The commands edit properties line by line instead of rewriting the YAML, so your own formatting, quoting and comments stay as they are.

## Settings

| Setting | Default |
| --- | --- |
| Applications folder | `current-jobs` |
| Application note | `job description.md` |
| Template (`{{date}}` = today) | `templates/job description.md`, or a built-in one if it does not exist |
| Folder name pattern | `{company} - {role} ({location})` |
| Log heading | `Log` |
| Before applying | `saved` (the first one is the status of a new application) |
| Outcomes | `rejected, ghosted, declined, rescinded, withdrawn` |
| Stale applications are marked | `ghosted` |
| Stages | Applied, OA, Interview, Offer (see below) |
| Files copied by *New application* | `resume.tex`, `Makefile` from the `resume` subfolder |
| Stale after | 30 days |

### Stages and outcomes

The pipeline is yours to define. **Stages** are the columns of the flow, in order; add, remove, rename or move them. The defaults:

| Stage | Status | Property | Label while there | Rounds |
| --- | --- | --- | --- | --- |
| Applied | `applied` | `applied` | Waiting | no |
| OA (online assessment) | `oa` | `oa_1`, `oa_2`, … | OA pending | yes |
| Interview | `interview` | `interview_1`, `interview_2`, … | In progress | yes |
| Offer | `offer` | `offered` | Open | no |

The status only says where an application is now; the property records that it got there, so the stage stays in the flow after the status moves on. A stage with rounds can be drawn as one column or as one per round.

**Outcomes** are any words you like for how an application ends. The defaults separate an offer you turned down (`declined`), an offer the company took back (`rescinded`) and dropping out yourself (`withdrawn`), but nothing depends on those words.

### Colours

Each node colour is a CSS variable named after its label, so a [CSS snippet](https://help.obsidian.md/snippets) can change it:

```css
body {
  --jobvault-rejected: #c0392b;
  --jobvault-in-progress: #f39c12;
}
```

## Install

Not in the community plugin list yet. Either:

- **BRAT**: install [BRAT](https://github.com/TfTHacker/obsidian42-brat), then *Add beta plugin* → `vdesmond/jobvault`.
- **Manually**: download `main.js`, `manifest.json` and `styles.css` from the latest [release](https://github.com/vdesmond/jobvault/releases) into `<vault>/.obsidian/plugins/jobvault/`, then enable JobVault under *Settings → Community plugins*.

## Development

```sh
npm install
npm test          # unit tests for the flow model and the note edits
npm run dev       # rebuild main.js on change
npm run build     # type-check + production bundle
JOBVAULT_VAULT=/path/to/vault npm run deploy   # build and copy into a vault
```

Releases: `npm version patch` (updates `manifest.json` and `versions.json`), push the tag, and the release workflow attaches the files to a draft release.

`src/model.ts` (flow model), `src/edits.ts` (note edits) and `src/dates.ts` do not import Obsidian and are covered by the tests in `tests/`, which run on a fictional job search (`tests/fixtures.ts`, also used for the screenshot).

## License

MIT
