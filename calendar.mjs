import { tool } from 'ai';
import { z } from 'zod';
import { decodePaymentRequiredHeader, decodePaymentResponseHeader } from '@x402/core/http';
import { registerExactEvmScheme } from '@x402/evm/exact/client';
import { wrapFetchWithPayment, x402Client } from '@x402/fetch';

const eventEndpoint = 'https://www.blockchainiq.co/api/x402/v1/event-risk';
const baseNetwork = 'eip155:8453';
const usdc = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const blockchainIqPayee = '0x617da9383fba67e86137bc4924b8b7e400fb7c9e';
const maxUsdcUnits = 50_000n;

export const calendarInput = z.object({
  days: z.number().int().min(1).max(30).default(7),
  minImportance: z.number().int().min(1).max(3).default(2),
}).strict();

const eventSchema = z.object({
  title: z.string(),
  date: z.iso.date(),
  time: z.string().nullable().optional(),
  region: z.string(),
  category: z.string(),
  importance: z.number().int().min(1).max(3),
  firm: z.boolean(),
  source: z.string(),
  sourceUrl: z.url({ protocol: /^https$/ }),
});

const eventResponse = z.object({
  data: z.object({ from: z.iso.date(), days: z.number().int(), events: z.array(eventSchema) }),
});

export function baseQuotes(version, requirements) {
  if (version !== 2) return [];
  return requirements.filter(({ scheme, network, amount, asset, payTo, extra, maxTimeoutSeconds }) =>
    scheme === 'exact' && network === baseNetwork &&
    typeof asset === 'string' && asset.toLowerCase() === usdc &&
    typeof payTo === 'string' && payTo.toLowerCase() === blockchainIqPayee &&
    extra?.name === 'USD Coin' && extra?.version === '2' &&
    (extra.paymentFlow == null || extra.paymentFlow === 'authorization') &&
    (extra.assetTransferMethod == null || extra.assetTransferMethod === 'eip3009') &&
    Number.isInteger(maxTimeoutSeconds) && maxTimeoutSeconds > 0 && maxTimeoutSeconds <= 300 &&
    typeof amount === 'string' && /^[1-9][0-9]{0,4}$/.test(amount) &&
    BigInt(amount) <= maxUsdcUnits,
  );
}

function requestUrl(input) {
  const { days, minImportance } = calendarInput.parse(input);
  const url = new URL(eventEndpoint);
  url.searchParams.set('days', String(days));
  url.searchParams.set('minImportance', String(minImportance));
  return url;
}

function options(signal) {
  return { redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000) };
}

export async function inspectCalendarQuote(input, fetchImpl = fetch) {
  const response = await fetchImpl(requestUrl(input), options());
  const header = response.headers.get('payment-required');
  if (response.status !== 402 || !header) throw new Error('Expected an x402 v2 challenge.');
  const offer = decodePaymentRequiredHeader(header);
  const [quote] = baseQuotes(offer.x402Version, offer.accepts);
  if (!quote) throw new Error('No authorized Base USDC quote at or below 0.05 USDC.');
  return { network: quote.network, baseUnits: quote.amount, asset: quote.asset, payTo: quote.payTo };
}

export function createCalendarTool({ signer, fetchImpl = fetch }) {
  const client = new x402Client();
  registerExactEvmScheme(client, { signer, networks: [baseNetwork] });
  client.registerPolicy(baseQuotes);
  const fetchPaid = wrapFetchWithPayment(fetchImpl, client);
  let used = false;

  return tool({
    description: 'With operator approval, retrieve one public calendar of scheduled events from Blockchain IQ. Returns official source links and distinguishes tentative dates. Costs up to 0.05 Base USDC. Supplies calendar evidence without investment recommendations.',
    inputSchema: calendarInput,
    needsApproval: true,
    execute: async (input, execution) => {
      const url = requestUrl(input);
      if (used) throw new Error('This tool instance has used its single request.');
      used = true;
      const response = await fetchPaid(url, options(execution?.abortSignal));
      if (!response.ok) throw new Error(`Calendar request failed with HTTP ${response.status}.`);
      const receiptHeader = response.headers.get('payment-response');
      if (!receiptHeader) throw new Error('No payment receipt was returned.');
      const receipt = decodePaymentResponseHeader(receiptHeader);
      if (!receipt.success || receipt.network !== baseNetwork || !/^0x[a-fA-F0-9]{64}$/.test(receipt.transaction)) {
        throw new Error('No successful Base transaction was reported.');
      }
      const { data } = eventResponse.parse(await response.json());
      return {
        from: data.from,
        days: data.days,
        events: data.events.sort((a, b) => a.date.localeCompare(b.date) || b.importance - a.importance),
        settlement: { network: receipt.network, transaction: receipt.transaction },
      };
    },
  });
}
