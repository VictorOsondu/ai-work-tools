# AI Work Tools

Practical browser-based tools for professionals using AI at work. No API keys, no sign-ups — everything runs in the browser, and nothing you put in leaves your device.

## Tools

| # | Tool | What it does |
|---|------|--------------|
| 6 | **Meeting Prep Generator** | Builds a structured AI prompt for any meeting type from your role, audience, goals, and constraints |
| 7 | **AI Task Decision** | Answers "Should I use AI for this task?" — five scored dimensions plus hard gates that block AI outright whatever the score |
| 8 | **AI Skill Gap Analysis** | 15-question assessment across 5 competencies — see your strengths and gaps on a radar chart |
| 9 | **AI Output Auditor** | Paste any AI output and get a structured audit — fact-check flags, tone analysis, bias markers, and AI-ism detection |
| 10 | **PDF to Markdown** | Converts digital-text PDFs to clean Markdown (and Markdown to a print-ready PDF) without uploading the file |
| 11 | **Markdown to LinkedIn** | Unicode bold/italic styling, a 3,000-character counter, fold markers — and the accessibility warning other formatters leave out |
| 12 | **Image Metadata Remover** | Shows the GPS, device and timestamp data hidden in a photo, then strips it losslessly — not a single pixel re-encoded |
| 13 | **Document Metadata Remover** | Strips author, company and revision history from Word, Excel and PowerPoint files; content stays byte-for-byte identical |
| 14 | **PII Scrubber** | Swaps names, emails and reference numbers for placeholders before you paste into an AI — and restores them in the reply |
| 15 | **Text Inspector** | Finds invisible characters and prompt-injection phrasing in text you are about to paste into an AI assistant |
| 16 | **Can I Put This In?** | Classifies what you are about to share with an AI as Public, Internal, Confidential or Restricted |
| 17 | **Token Counter** | Exact GPT token counts with a visualiser, labelled Claude estimates, and dated pricing — counted locally |

Tools 10–17 also run hosted (with site chrome) at [tools.aitutorium.com](https://tools.aitutorium.com/).

## How they connect

- **Task Decision** helps you decide whether AI is right for the task
- **Can I Put This In?**, **PII Scrubber**, **Text Inspector** and the two **metadata removers** control what travels when you do
- **Meeting Prep** builds the prompt; **Token Counter** and **PDF to Markdown** keep it efficient
- **Output Auditor** checks the AI's response before you use it
- **Skill Gap** shows you where to improve across all of the above

These complement the [AI Teaching Tools](https://github.com/VictorOsondu/ai-teaching-tools) — those explain how AI works, these help you use it at work.

## Design principles

- **Self-contained** — every tool folder is a single `index.html` that runs entirely client-side; double-click it and it works, no server, no network
- **Verifiable privacy** — open the network tab, or switch off Wi-Fi and keep using it: your files and text are never uploaded
- **Assumes intelligence, never assumes knowledge** — plain English, no jargon
- **Honest limits** — each tool says plainly what it cannot do, rather than letting you find out the hard way
- **Keyboard accessible** with `prefers-reduced-motion` support
- **No hype language** — calm authority, not "Amazing! Watch this!"

## Usage

Open any `index.html` file in a browser. That's it.

## Development

Tools 6, 8 and 9 are hand-written single-file HTML. Tool 7 and tools 10–17 are built from TypeScript source in `src/`:

```sh
npm install
npm test          # vitest — unit tests per tool (plus an exiftool oracle, skipped if exiftool is absent)
npm run build     # rebuilds every tool-N folder from src/tools/ (vite, single-file output)
```

The committed `tool-N-*/index.html` files are build outputs — edit `src/tools/<name>/` and rebuild rather than editing them directly.

## Author

**Victor Osondu** — Founder, [AI Tutorium](https://aitutorium.com)

## License

Code is [MIT](LICENSE). The original single-file tools (6, 8 and 9) may also be reused under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) as noted in their attribution headers. Detection rules in the PII Scrubber and Text Inspector derive from privpdf (Apache-2.0) — see [NOTICE](NOTICE).
