import { privateKeyToAccount } from 'viem/accounts';
import { createCalendarTool, inspectCalendarQuote } from './calendar.mjs';

const mode = process.argv[2] ?? '--quote';
if (mode !== '--quote' && mode !== '--pay') throw new Error('Use --quote or --pay.');
const input = {
  days: Number(process.argv[3] ?? 7),
  minImportance: Number(process.argv[4] ?? 2),
};
const quote = await inspectCalendarQuote(input);
if (mode === '--quote') {
  console.log(JSON.stringify(quote, null, 2));
} else {
  const key = process.env.X402_PRIVATE_KEY;
  if (!key) throw new Error('Set a dedicated Base signer in X402_PRIVATE_KEY.');
  const calendar = createCalendarTool({ signer: privateKeyToAccount(key) });
  const result = await calendar.execute(input, {});
  console.log(JSON.stringify(result, null, 2));
}
