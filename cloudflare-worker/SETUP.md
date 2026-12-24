# Cloudflare setup for Pinnacle Pocket

This folder contains the Cloudflare Worker backend for the optional **Ask the Rules** feature.

## Important: no API key goes in the website

The Worker uses a Cloudflare Workers AI binding named `AI`. Cloudflare authenticates that binding inside the Worker, so you do **not** need to paste an API token into `index.html`, GitHub, or this chat.

## Deploy it

1. Sign in to Cloudflare. If account setup or billing controls are needed, have a parent or guardian help.
2. Open **Workers & Pages** and choose **Create** / **Create application**.
3. Choose the option to connect or import a Git repository, then select `Person87-93/pinnacle-rulebook`.
4. Set the Worker project root directory to `cloudflare-worker`. The configuration file is `wrangler.jsonc`; the entry point is `src/index.js`.
5. Deploy the Worker. The config declares the Workers AI binding named `AI`.
6. In the Worker dashboard, confirm that **AI** is listed as a binding. If the dashboard asks you to add it manually, add a Workers AI binding named exactly `AI`.
7. Copy the deployed `workers.dev` URL. It should look similar to `https://pinnacle-pocket-ai.<your-subdomain>.workers.dev`.

Do not enable a paid plan or paid model just to test this. Workers AI's Free plan currently includes 10,000 Neurons per day; once that free allocation is used, requests fail until the daily reset unless the account is upgraded. Keep the account on Free. See Cloudflare's [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/).

## Connect the website

1. Open [Pinnacle Pocket](https://person87-93.github.io/pinnacle-rulebook/).
2. Open the **Ask** tab.
3. Paste the Worker URL into **Worker URL**.
4. Tap **Save connection**, then **Test connection**.
5. Ask a test question, such as: "Can the robot carry one pin, one cup, and a stack at the same time?"

The Worker URL is public and is not a secret. The website saves it only in that browser's local storage. The website sends the question and its quick-reference summaries as a fallback. The Worker retrieves the current official Achieve manual, uses a best-effort in-memory cache for up to one hour per warm Worker instance, and organizes the manual into four retrieval groups: Competition Foundations (manual section 1), Robot Design and Construction (section 2), Match Rules and Gameplay (sections 3-5), and Judging and Event Operations (sections 6-7). Each group is further divided into topic subsections while preserving the original rule numbers. Long rules are split into independently retrievable paragraph-sized pieces so exceptions near the end of a rule are not lost through truncation. The Worker returns retrieval diagnostics, and the Ask tab displays the rule sections and excerpts actually supplied to the model. It also checks the official Achieve Q&A page. If that page has no answered entries, the Worker explicitly tells the model not to invent Q&A clarifications.

## Current limitations

- Manual retrieval is based on the live official manual, split into four main topic groups and smaller rule-level chunks. Retrieval diagnostics show which chunks were supplied, but a relevant section can still be missed by keyword ranking.
- The official Q&A is checked live, but the page may have no answered entries or may not expose every item in a form the Worker can parse.
- The model is instructed to avoid unsupported conclusions and invented rule numbers. Still verify the official manual and current Q&A.
- The Worker is publicly reachable. CORS limits normal browser use to the GitHub Pages origin, but CORS is not authentication and does not prevent direct non-browser requests. Do not treat this prototype as a private service or rely on it for official rulings.
- The AI feature requires an internet connection. The rest of Pinnacle Pocket remains usable offline.
- If the Worker URL changes, update it in the Ask tab.

Official docs:
- [Workers AI REST API and token setup](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)
- [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Workers configuration and AI binding](https://developers.cloudflare.com/workers/wrangler/configuration/)
