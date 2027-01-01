# Code Dock Agent

Open a GitHub repository in Code Dock, click **Agent**, and expand the provider name at the top. Choose a provider and model, connect it, and click **Use**. Only send code you have permission to share.

## Using a phone

**Run (Cloud)** launches the repository in E2B through the Code Dock backend. The operator needs `E2B_API_KEY` for that button. This is independent of your agent provider. Each session clones the public GitHub branch into a separate VM and overlays eligible text drafts before starting a preview or check. Stop the sandbox when finished. Checks and preview share that session.

For phone-only chat, choose OpenRouter, sign in or paste a personal key, and tap **Remember on this device** before **Use OpenRouter**. This step is optional. Code Dock remembers one connection per provider and opens the most recently saved one when the IDE starts. It asks again before enabling potentially billable providers. Check the provider dashboard for account quotas. The local bridge options require software on the browser's device and are generally unsuitable for phones.

Saved keys are encrypted with a non-exportable Web Crypto key in IndexedDB. The same browser profile on this origin unlocks them automatically. Anyone using the profile and scripts running on the site can use them. Save only on a private, locked device. A different browser, a different domain, private browsing, clearing site data or storage eviction can require reconnection. A revoked or expired credential needs replacing. For Puter, Code Dock saves the selection and relies on the SDK's own session.

**Forget saved connection** deletes Code Dock's stored copy while keeping the current connection in memory. **Disconnect** also removes the active connection and signs out of Puter if selected. Existing open tabs may still have in-memory credentials until closed. To invalidate a provider key, revoke it on the provider's dashboard. This setting does not save chat history, repository drafts, GitHub push tokens or temporary sandbox passwords.

## Ways to connect

| Option | What the user needs | What can cost money |
| --- | --- | --- |
| [OpenRouter](https://openrouter.ai/docs/guides/overview/auth/oauth) | Sign in via PKCE or paste a key. The selector accepts [openrouter/free](https://openrouter.ai/openrouter/free) and IDs ending in `:free`. | Free-model quotas and availability vary. Routing can send data to multiple providers. |
| [Z.AI](https://docs.z.ai/guides/overview/pricing) | Personal key with GLM-4.7-Flash or GLM-4.5-Flash. | Free models at the time of integration. Check the current price before use. |
| [Groq](https://console.groq.com/docs/rate-limits) | Personal key, or use the shared quota when the operator enables it. | Per-model limits and the account's billing plan apply. |
| [Google AI Studio](https://ai.google.dev/gemini-api/docs/pricing) | Gemini Developer API key from an eligible project. | Model, billing project and region matter. Check how free data is used. |
| [NVIDIA NIM](https://developer.nvidia.com/nim) | Developer Program access and an API key. | Free prototyping is subject to model terms. |
| [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) | Cloudflare account ID and scoped Workers AI token. | 10,000 Neurons/day included. Paid overages are possible. |
| [Vercel AI Gateway](https://vercel.com/docs/ai-gateway/pricing) | Gateway key. Verify the selected model is eligible on the dashboard. | Free tier includes $5/month for eligible models. |
| [Cohere](https://docs.cohere.com/docs/rate-limits) | Trial key for evaluation. | Trial keys have a 1,000-call monthly cap. |
| [Cerebras](https://inference-docs.cerebras.ai/console/account-billing) | Cloud key. Verify trial credit in the console. | Eligible accounts receive $5 for 30 days after payment verification. |
| [Puter.js](https://docs.puter.com/user-pays-model/) | Allow popups, sign in and confirm usage. | The user's account covers usage. The SDK can persist its session. Disconnect in the Puter panel to sign out. |
| [OpenAI API](https://developers.openai.com/api/docs/quickstart) | Platform API key. | API usage is billed separately from ChatGPT. |
| [Chrome AI](https://developer.chrome.com/docs/ai/prompt-api) or [WebLLM](https://webllm.mlc.ai/docs/user/basic_usage.html) | A supported device, HTTPS or localhost, and space for model downloads. WebLLM requires WebGPU. | On-device inference uses local resources and bandwidth. |
| [Ollama](https://docs.ollama.com/faq) | Run `ollama pull qwen2.5-coder:7b` locally. Set `OLLAMA_ORIGINS` to the exact IDE origin and restart Ollama. Allow local network access. | Use local models. Code Dock connects from the browser to 127.0.0.1 port 11434. |
| [OpenCode on E2B](https://opencode.ai/docs/console/models/) | Personal [E2B key](https://e2b.dev/pricing). Each message starts a separate short-lived sandbox running OpenCode CLI. | E2B compute consumes credits. Big Pickle is temporarily free and data may be used for training. Use public code only. |

Limits can change. Code Dock cannot enforce an account's remaining balance. Use free-only projects and provider-side spending limits where available. Failed requests never trigger automatic provider switching. Stop cancels waiting where supported. A provider may still finish or charge for the request.

## Coding agents on the user's machine

Select the agent in the panel, follow its setup steps and download the **bridge**. Run it from the download directory with Node 22+ on the computer running the browser. Use the exact trusted site origin shown in the panel. For local development run `node code-dock-bridge.mjs http://localhost:3000`. Enter the printed pairing code in Code Dock. Allow local network access if prompted. The bridge listens on loopback port 47831, accepts one request at a time, and issues a new code on restart. Stop it with Ctrl+C.

- [Codex](https://developers.openai.com/codex/auth) uses `codex login` and your local CLI session. Pick ChatGPT to use your [plan allowance](https://developers.openai.com/codex/pricing). A CLI API key uses API billing. Use a current Codex CLI supporting ephemeral runs and `--ignore-user-config`.
- [OpenCode](https://opencode.ai/docs/cli/) uses the pinned 1.19.0 CLI with Big Pickle or your configured default. Use `opencode auth login` for providers requiring authentication. Review provider data policies.
- [Pi](https://github.com/badlogic/pi-mono/tree/main/packages/coding-agent) uses the locally selected model. In a Pi session use `/login` and select a model, then exit before starting the bridge.
- [OpenHands](https://docs.openhands.dev/sdk/guides/hello-world) uses the Python SDK. Install it in the same environment as the bridge's `python` on Windows or `python3` elsewhere. Set `LLM_MODEL`, `LLM_API_KEY` and optionally `LLM_BASE_URL` in that terminal.

The bridge runs installed software with the local user's permissions in a temporary directory. Use trusted installations, configurations, repositories and IDE deployments. Tool restrictions are defense in depth. The directory is not an OS security boundary. The bridge sends the supplied conversation to the agent over stdin. The agent can retain session data according to its configuration.

## Ask, Plan and Agent

Open the **Agent** panel and choose a mode.

- **Ask** can search the imported repository, read files and answer questions.
- **Plan** investigates without editing and returns a proposed sequence of changes and tests.
- **Agent** can also replace unique blocks in previously read files and create text files. It applies changes to local drafts during the task. Expand a change to see the edited span or tap **Open**. Use **Undo last task edits** before manually editing or committing. **Commit & Push** requires explicit review and confirmation for each file. The agent cannot push.

Use `@src/index.ts` to prioritize a file. The model can request more source as needed. Reads are paginated and searches use literal strings. Only imported text files and drafts are available. Import exclusions, binary files and files over 1.5 million bytes can limit coverage. Filename filters cannot identify all secrets. Turn off repository context to disable workspace tools and sharing of repository data. Only connect trusted providers.

The browser runs the loop, so keep the tab active. Stop cancels the current request where supported and retains drafts for review. Reloading loses unsaved drafts. **Settings** lets you adjust model calls per task, API output budget, and reasoning effort on supported models. The default is 24 calls, with a maximum selectable budget of 96. Tool calls, model retries and extra context consume quota. The agent uses native function calls where supported, or structured JSON operations with the same permissions. Bridges keep their local command restrictions. Context budgets are estimates per provider. Older history is condensed into excerpts. A model may still stop early or fail to follow the protocol.

**Remember this project chat** is opt-in. Code Dock encrypts up to 100 recent chat messages in this browser for the current container, provider, model and context setting. Memory includes pasted code and draft paths. It does not restore draft contents, a VM or a running task. The connection and chat have separate settings. Uncheck chat memory to remove the stored transcript or use the trash icon to clear it.

### Cloud verification

**Cloud checks & preview** is enabled by default for Agent mode with context. Disable it before sending a request if you do not trust the repo or do not want E2B usage. E2B runs the repository's own code, including dependency scripts, with network access. Check output may be sent to the model. Keep secrets out of the repository. The IDE does not inject model or GitHub credentials into the preview VM.

The agent can request install, test, build, lint, typecheck, tsc, node-test, pytest and unittest commands. Before finishing it checks for typecheck, test and build scripts in affected npm packages and looks for Python tests. Failed verification is returned to the model while steps remain. Check the activity log for actual results. The preview expects a supported npm dev server. Non-web projects and projects requiring extra services may need manual setup. Cloud checks and previews use the server's E2B credits even with a free model. The separate OpenCode inference sandbox uses the personal E2B key.

## Operator setup

Use Node 22+ and the existing project setup. Set `VITE_API_URL` to the trusted HTTPS backend including `/api` and allow the exact frontend origin in backend CORS. Only shared Groq requires the backend's `GROQ_API_KEY`. Personal keys pass through the backend in the Authorization header on each request. Keep request bodies and authorization headers out of access logs, traces and error reports. The IDE keeps pasted keys in memory unless the user explicitly saves them. Revoke issued keys at the provider when necessary.

Serve `/agent-auth.html` as a separate HTML entry with `Cross-Origin-Opener-Policy: same-origin-allow-popups`. Keep the main page's cross-origin isolation settings. Serve `/code-dock-bridge.mjs` as a static file. The dev server and Vercel configuration include these settings. Deploy both frontend and backend together.

Cloud sessions use random capabilities kept in process memory. Use one backend instance or sticky routing. A backend restart loses active mappings. VMs have a 15-minute inactivity timeout. Restrict access and enforce per-user compute quotas before opening cloud execution to the public.

Run `node --test backend/test/*.test.js frontend/test/*.test.mjs` on Node 24 from the repository root with port 47831 available. Run `npx tsc --noEmit` and `npm run build` in the frontend. Tests mock upstream inference and do not verify a real account's quota.
