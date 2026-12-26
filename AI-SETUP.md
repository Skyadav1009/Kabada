# Kabada Agent

Open a GitHub repository in Kabada, click **Agent**, and expand the provider name at the top. Choose a provider and model, connect it, and click **Use**. Only send code you have permission to share.

## Using a phone

**Run (Cloud)** launches the repository in E2B through the Kabada backend. The operator needs `E2B_API_KEY` for that button. This is independent of your agent provider. Running the repository uses the committed GitHub branch. Push edits before restarting the cloud preview.

For phone-only chat, choose OpenRouter, sign in or paste a personal key, and tap **Remember on this device** before **Use OpenRouter**. This step is optional. Kabada remembers one connection per provider and opens the most recently saved one when the IDE starts. It asks again before enabling potentially billable providers. Check the provider dashboard for account quotas. The local bridge options require software on the browser's device and are generally unsuitable for phones.

Saved keys are encrypted with a non-exportable Web Crypto key in IndexedDB. The same browser profile on this origin unlocks them automatically. Anyone using the profile and scripts running on the site can use them. Save only on a private, locked device. A different browser, a different domain, private browsing, clearing site data or storage eviction can require reconnection. A revoked or expired credential needs replacing. For Puter, Kabada saves the selection and relies on the SDK's own session.

**Forget saved connection** deletes Kabada's stored copy while keeping the current connection in memory. **Disconnect** also removes the active connection and signs out of Puter if selected. Existing open tabs may still have in-memory credentials until closed. To invalidate a provider key, revoke it on the provider's dashboard. This setting does not save chat history, repository drafts, GitHub push tokens or temporary sandbox passwords.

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
| [Ollama](https://docs.ollama.com/faq) | Run `ollama pull qwen2.5-coder:7b` locally. Set `OLLAMA_ORIGINS` to the exact IDE origin and restart Ollama. Allow local network access. | Use local models. Kabada connects from the browser to 127.0.0.1 port 11434. |
| [OpenCode on E2B](https://opencode.ai/docs/console/models/) | Personal [E2B key](https://e2b.dev/pricing). Each message starts a separate short-lived sandbox running OpenCode CLI. | E2B compute consumes credits. Big Pickle is temporarily free and data may be used for training. Use public code only. |

Limits can change. Kabada cannot enforce an account's remaining balance. Use free-only projects and provider-side spending limits where available. Failed requests never trigger automatic provider switching. Stop cancels waiting where supported. A provider may still finish or charge for the request.

## Coding agents on the user's machine

Select the agent in the panel, follow its setup steps and download the **bridge**. Run it from the download directory with Node 22+ on the computer running the browser. Use the exact trusted site origin shown in the panel. For local development run `node kabada-bridge.mjs http://localhost:3000`. Enter the printed pairing code in Kabada. Allow local network access if prompted. The bridge listens on loopback port 47831, accepts one request at a time, and issues a new code on restart. Stop it with Ctrl+C.

- [Codex](https://developers.openai.com/codex/auth) uses `codex login` and your local CLI session. Pick ChatGPT to use your [plan allowance](https://developers.openai.com/codex/pricing). A CLI API key uses API billing. Use a current Codex CLI supporting ephemeral runs and `--ignore-user-config`.
- [OpenCode](https://opencode.ai/docs/cli/) uses the pinned 1.19.0 CLI with Big Pickle or your configured default. Use `opencode auth login` for providers requiring authentication. Review provider data policies.
- [Pi](https://github.com/badlogic/pi-mono/tree/main/packages/coding-agent) uses the locally selected model. In a Pi session use `/login` and select a model, then exit before starting the bridge.
- [OpenHands](https://docs.openhands.dev/sdk/guides/hello-world) uses the Python SDK. Install it in the same environment as the bridge's `python` on Windows or `python3` elsewhere. Set `LLM_MODEL`, `LLM_API_KEY` and optionally `LLM_BASE_URL` in that terminal.

The bridge runs installed software with the local user's permissions in a temporary directory. Use trusted installations, configurations, repositories and IDE deployments. Tool restrictions are defense in depth. The directory is not an OS security boundary. The bridge sends the supplied conversation to the agent over stdin. The agent can retain session data according to its configuration.

## Context and edits

With context enabled the IDE includes repository metadata, a bounded file tree, the current draft and selected text files. Use `@src/index.ts` to prioritize a file. Filters omit common secret filenames but cannot identify all sensitive content. Turn off context before asking a general question. Changing provider, model, credentials or context clears chat history. Review the complete suggested text before applying. Suggestions replace entire files and can omit code when input is truncated. Applied drafts live in memory. Push each file explicitly before leaving the IDE. Agents do not control the preview terminal or push automatically.

## Operator setup

Use Node 22+ and the existing project setup. Set `VITE_API_URL` to the trusted HTTPS backend including `/api` and allow the exact frontend origin in backend CORS. Only shared Groq requires the backend's `GROQ_API_KEY`. Personal keys pass through the backend in the Authorization header on each request. Keep request bodies and authorization headers out of access logs, traces and error reports. The IDE keeps pasted keys in memory unless the user explicitly saves them. Revoke issued keys at the provider when necessary.

Serve `/agent-auth.html` as a separate HTML entry with `Cross-Origin-Opener-Policy: same-origin-allow-popups`. Keep the main page's cross-origin isolation settings. Serve `/kabada-bridge.mjs` as a static file. The dev server and Vercel configuration include these settings. Deploy both frontend and backend together.

Run `node --test backend/test/*.test.js` from the repository root with port 47831 available. Run `npx tsc --noEmit` and `npm run build` in the frontend. Tests mock upstream inference and do not verify a real account's quota.
