# Cuppa Video for GitBook

A GitBook integration that turns a docs topic into a Cuppa hand-drawn explainer video.

## What it does

1. Adds a **Cuppa video** block to the GitBook editor.
2. Accepts a topic or documentation URL.
3. Calls Cuppa's hand-drawn generation API.
4. Polls the job and opens the finished MP4.

## How GitBook installation works

There is **no separate end-user signup inside GitBook**. GitBook already handles user identity and permissions.

- A GitBook organization or space admin installs the integration.
- The admin connects Cuppa once by pasting a Cuppa API key.
- Everyone in that GitBook space can use the **Cuppa video** block.
- Cuppa usage and credits are tied to that Cuppa API key/account.

For a true per-user Cuppa signup flow, add OAuth/account linking later. The current integration uses an organization-level Cuppa key, which is the right B2B model.

## Accounts, signup, and payment

GitBook is not the billing system for this integration.

- **Recommended B2B flow:** a GitBook org admin creates/pays for a Cuppa account at cuppai.top, then pastes the Cuppa API key into the integration configuration.
- **Per-user flow:** add an OAuth connection to Cuppa so each GitBook user can sign up and pay on Cuppa. The GitBook integration remains the UI; Cuppa handles auth, credits, and payment.
- **GitBook Marketplace:** useful for discovery/installation, but do not assume it handles your per-user payments. Use Cuppa checkout or your own billing page.

## Setup

```bash
npm install
cp .env.example .env
# Add your Cuppa API key to .env
npm run typecheck
```

## Publish to GitBook

```bash
npm install -g @gitbook/cli
gitbook auth
gitbook integration publish
```

Before publishing, replace `organization: cuppaai` in `gitbook-manifest.yaml` with your GitBook organization id.

## Validate

- Generate a video from a short topic.
- Wait for completion.
- Confirm the generated MP4 opens and downloads.
- Test with a private GitBook space to verify permissions.
