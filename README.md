<div align="center">
  <img src="docs/banner.png" width="800" alt="JobVault">
  <p><em>A minimal, opinionated job tracker with Sankey and timelines.</em></p>
</div>

JobVault is an Obsidian plugin that grew out of how I organized my own job applications with my agent. It is simple to set up and understand, doesn't have too many distracting functionalities and is designed to work in tandem with an agent of choice.

![Application flow](docs/flow.png)

## Using it with an agent

You can use the **Write agent instructions** command once which writes an `AGENTS.md` in the applications folder with the note format using the current settings.

After which standard agentic flow works:

- *"New application: Northwind Signal, firmware intern, New York. Here is the listing: …"* -> New folder and note is created with the JD and front matter.
- *"Northwind rejected me, here is the email."* -> The note is updated with the outcome and date.

When a note does not fit the format (an unknown status, a missing date, a rating stored as text, a log line without a date), the flow tab shows a **needs attention** button that lists what to fix.

After changing the settings, the same button reminds you when `AGENTS.md` no longer matches them and can update it. That only replaces its own part of the file, so you can add your own rules around it. Everything also works by hand, with the [commands](#commands) below.

## Flow

Click the ribbon icon or run **Open application flow** to either start a **New application** or handle **Stale applications**.

This is the expected flow:
**Applied → OA → Interview → Offer → outcome**

The stages and outcomes are [yours to define](#stages-and-outcomes). Applications still open end in **Waiting**, **In progress** or **Open**.

Interactions:
- **Hover** a node or a band: the applications in it, with a hint (rounds done or the next interview, days waiting, offer date, etc.). For a small outcome group it also shows the log line that explains the outcome, such as the rejection email.
- **Hovering** lights up the whole path of those applications.
- **Click** opens the note, or a menu when there are several.

JobVault diagram(s) redraw by themselves whenever an application note changes.
To put a diagram inside a note as well, add an empty code block with its name on the first line, right after the backticks:
````markdown
```jobvault-flow
```

```jobvault-timeline
```
````

## Timeline

Switch between **Flow** and **Timeline** at the top of the tab.

![Application timeline](docs/timeline.png)

- An **outlined** marker has not happened yet, usually a future interview or has no date recorded.
- **Stale** applications fade out after their last activity instead of ending in a marker.
- **Closed** applications are folded away under the active ones.
- Hover and click work as in the flow.

Outcomes have no date of their own: the timeline takes it from the log line that explains the outcome.

## Organization

This is heavily opinionated and based on how I usually organize my job search documents.

```
applications/
  AGENTS.md
  Northwind Signal - Firmware Intern (New York)/
    application.md
    resume/
      resume.tex
      resume.pdf
    cover-letter/
      cover-letter.tex
      cover-letter.pdf
```

`application.md` has the status in its properties, the listing, and a dated log at the end:

```markdown
---
company: Northwind Signal
role: Firmware Intern
location: New York
status: interview
applied: 2026-11-10
offered:
interview_1: 2026-12-07T11:30:00
interview_1_meeting: "https://…"
interview_2: 2026-12-16T10:00:00
interview_2_meeting: "https://…"
prep: true
url: "https://…"
---

The job listing…

## Log

- 2026-11-10 applied
- 2026-12-07 hiring manager screen
- 2026-12-16 two technical interviews
```

Log lines can come from your agent, from you via the commands or just direct editing.

The plugin has certain expectations and assumptions:

- An application **reached a stage** if the stage's property is set (`offered`, any `interview_N`, …) or its status is that stage's right now. Keep the property when the status moves on.
- Only applications with an `applied` date are drawn.
- The **log** is a list of `- YYYY-MM-DD text` lines under its heading, anywhere in the note. It ends at the next heading of the same level.

Folder names, the note name, the log heading, the stages with their statuses and properties, the outcomes and the other property names (`company`, `role`, `url`, …) are settings.

## Commands

| Command | Function |
| --- | --- |
| **Update status** | Sets the status and appends a dated log line (your note, or "status → x"). The first time an application reaches a stage, it also fills that stage's date (for a stage with rounds, only if you ask) |
| **Add interview** | Fills the next free `interview_N` with the date and time, the meeting link of that round (`interview_N_meeting`), sets the status to interview (unless it is already at a later stage), creates an interview prep note and appends a log line. Works for any stage with rounds, such as an OA. |
| **New application** | Creates the folder (from a specified pattern) and the note from your template, and can copy files such as the résumé and cover letter from an earlier application to tailor. |
| **Stale applications** | Lists applications still at the first stage with no log activity for 30 days (configurable), each with *Open* and *Mark ghosted* buttons. |
| **Open application flow** | Opens the diagram in its own tab, or switches to it. Also on the ribbon. |
| **Write agent instructions** | Writes or updates `AGENTS.md` in the applications folder. Also a button in the settings. |

The same actions are on the right-click menu of an application folder (or any file in it) in the file explorer, and **New application** on the applications folder itself. **Join next interview** is there too when the next round has a meeting link. When the open note belongs to an application, the status bar shows its status, with the next interview date if there is one; click it to update the status.

## Settings

| Setting | Default |
| --- | --- |
| Applications folder | `applications` |
| Application note (can use `{company}`, `{role}`, `{location}`) | `application.md` |
| Template (`{{date}}` = today) | empty: a built-in one |
| Folder name pattern | `{company} - {role} ({location})` |
| Log heading | `Log` |
| Before applying | `saved` (the first one is the status of a new application) |
| Outcomes | `rejected, ghosted, declined, rescinded, withdrawn` |
| Stale applications are marked | `ghosted` |
| Stages | Applied, OA, Interview, Offer (see below) |
| Files copied by *New application* | `resume/resume.tex`, `cover-letter/cover-letter.tex` |
| Stale after | 30 days |
| Property names | `company`, `role`, `location`, `country`, `status`, `url`, `meeting`, `prep`, `rating` |

### Stages and outcomes

You can define the pipeline as you wish! **Stages** are the columns of the flow, in order; add, remove, rename or move them. The defaults:

| Stage | Status | Property | Label while there | Rounds |
| --- | --- | --- | --- | --- |
| Applied | `applied` | `applied` | Waiting | no |
| OA (online assessment) | `oa` | `oa_1`, `oa_2`, … | OA pending | yes |
| Interview | `interview` | `interview_1`, `interview_2`, … | In progress | yes |
| Offer | `offer` | `offered` | Open | no |

The status only says where an application is now; the property records that it got there, so the stage stays in the flow after the status moves on. A stage with rounds can be drawn as one column or as one per round.

**Outcomes** are any words you like for how an application ends. The defaults separate an offer you turned down (`declined`), an offer the company took back (`rescinded`) and dropping out yourself (`withdrawn`), but nothing depends on those words.

### Colours

It is possible to configure colors via variables in a [CSS snippet](https://help.obsidian.md/snippets):

```css
body {
  --jobvault-rejected: #c0392b;
  --jobvault-in-progress: #f39c12;
}
```

## Install

- **Community plugins**: search for JobVault under *Settings → Community plugins → Browse*, or open its [page](https://community.obsidian.md/plugins/jobvault).
- **BRAT**: install [BRAT](https://github.com/TfTHacker/obsidian42-brat), then *Add beta plugin* → `vdesmond/jobvault`.
- **Manually**: download `main.js`, `manifest.json` and `styles.css` from the latest [release](https://github.com/vdesmond/jobvault/releases) into `<vault>/.obsidian/plugins/jobvault/`, then enable JobVault under *Settings → Community plugins*.

## Development

Since this is heavily opinionated and opinions differ, feel free to fork and modify it to suit your needs.

```sh
npm install
npm test
npm run dev
npm run build
JOBVAULT_VAULT=/path/to/vault npm run deploy
```

`npm run deploy` builds the plugin and copies it into that vault. You'd have to enable JobVault under *Settings → Community plugins* for the first time and after that, reload it there to pick up changes.

## License

MIT
