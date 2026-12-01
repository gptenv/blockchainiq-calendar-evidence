# Blockchain IQ calendar evidence tool

A Vercel AI SDK tool that retrieves one calendar of upcoming public events. It keeps the official source URL and tentative status for each event, so an assistant can show its evidence when comparing dates or planning publication. The tool uses the Blockchain IQ `event-risk` endpoint and returns the Base settlement transaction reported by the API.

## Run locally

Requires Node.js 24 or later. Install locked dependencies and run the offline checks.

```sh
npm ci --ignore-scripts
npm test
```

Inspect a live quote without a signer or payment. Arguments select the number of days and minimum importance.

```sh
npm run calendar -- --quote 7 2
```

## Make one paid call

With express authorization and a dedicated funded Base signer in `X402_PRIVATE_KEY`, run the command below. Keep the signer in an environment secret outside this checkout.

```sh
npm run calendar -- --pay 7 2
```

The tool allows only the published Blockchain IQ address, canonical USDC on Base, and x402 v2 exact authorization capped at 50,000 atomic units (0.05 USDC). It rejects redirects and limits each tool instance to one attempt. A network error after authorization may leave settlement ambiguous. Check the wallet’s activity before making another attempt.

The following wiring lets the Vercel AI SDK manage the approval step. Reuse the same instance for an approved one-shot workflow.

```js
import { createCalendarTool } from './calendar.mjs';

const tools = { calendar: createCalendarTool({ signer }) };
// Supply tools to your AI SDK application and enable its tool-approval flow.
```

The offline suite uses a temporary throwaway signer with a simulated API. The unsigned production quote has been verified. The contest requires a successful mainnet transaction and public repository for a submission. [Rules](https://www.blockchainiq.co/happy-holidays) · [API catalog](https://www.blockchainiq.co/api/x402/v1)
