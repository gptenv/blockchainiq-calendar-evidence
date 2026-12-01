import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodePaymentRequiredHeader, encodePaymentResponseHeader } from '@x402/core/http';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { baseQuotes, createCalendarTool, inspectCalendarQuote } from './calendar.mjs';

const url = 'https://www.blockchainiq.co/api/x402/v1/event-risk';
const quote = {
  scheme: 'exact', network: 'eip155:8453', amount: '50000',
  asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  payTo: '0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e',
  maxTimeoutSeconds: 300, extra: { name: 'USD Coin', version: '2' },
};

function challenge(requirement = quote) {
  const payment = encodePaymentRequiredHeader({
    x402Version: 2,
    resource: { url, description: 'Fixture', mimeType: 'application/json' },
    accepts: [requirement],
  });
  return new Response('', { status: 402, headers: { 'PAYMENT-REQUIRED': payment } });
}

function offlineSigner() {
  return privateKeyToAccount(generatePrivateKey());
}

test('only accepts the exact authorized asset, payee, scheme, chain, flow, and amount', () => {
  assert.deepEqual(baseQuotes(2, [quote]), [quote]);
  assert.deepEqual(baseQuotes(1, [quote]), []);
  for (const change of [
    { amount: '50001' }, { amount: '00' }, { amount: '1e2' }, { payTo: quote.asset },
    { asset: quote.payTo }, { network: 'eip155:137' }, { scheme: 'upto' },
    { maxTimeoutSeconds: 301 }, { extra: { ...quote.extra, paymentFlow: 'upfront' } },
    { extra: { ...quote.extra, assetTransferMethod: 'permit2' } },
  ]) assert.deepEqual(baseQuotes(2, [{ ...quote, ...change }]), [], JSON.stringify(change));
});

test('quote mode only sends the unsigned request', async () => {
  let count = 0;
  const result = await inspectCalendarQuote({}, async (requestUrl, options) => {
    count++;
    assert.equal(requestUrl.pathname, '/api/x402/v1/event-risk');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers, undefined);
    return challenge();
  });
  assert.equal(result.baseUnits, '50000');
  assert.equal(count, 1);
});

test('an out-of-policy quote never receives an authorization', async () => {
  let count = 0;
  const calendar = createCalendarTool({ signer: offlineSigner(), fetchImpl: async () => {
    count++;
    return challenge({ ...quote, amount: '60000' });
  }});
  await assert.rejects(calendar.execute({}, {}), /filtered out/);
  assert.equal(count, 1);
});

test('one approval signs one fixture request and returns a receipt with source links', async () => {
  const transaction = `0x${'ab'.repeat(32)}`;
  const requests = [];
  const calendar = createCalendarTool({ signer: offlineSigner(), fetchImpl: async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    if (requests.length === 1) return challenge();
    assert.ok(request.headers.get('payment-signature'));
    return Response.json({ data: { from: '2026-12-01', days: 7, events: [{
      title: 'Fixture release', date: '2026-12-03', region: 'US', category: 'Macro',
      importance: 3, firm: true, source: 'FRED', sourceUrl: 'https://fred.stlouisfed.org/releases/calendar',
    }] }}, { headers: { 'payment-response': encodePaymentResponseHeader({ success: true, network: quote.network, transaction }) } });
  }});
  assert.equal(calendar.needsApproval, true);
  const result = await calendar.execute({}, {});
  assert.equal(result.events[0].source, 'FRED');
  assert.equal(result.settlement.transaction, transaction);
  assert.ok(requests.every(request => request.redirect === 'error'));
  await assert.rejects(calendar.execute({}, {}), /single request/);
  assert.equal(requests.length, 2);
});

test('verification treats a response without a settlement receipt as incomplete', async () => {
  const calendar = createCalendarTool({ signer: offlineSigner(), fetchImpl: async () => Response.json({ data: {} }) });
  await assert.rejects(calendar.execute({}, {}), /No payment receipt/);
});
