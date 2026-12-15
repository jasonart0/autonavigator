const costs = {
  responses: 'AUTO_NAVIGATOR_RESERVE_RESPONSES_USD',
  'audio/speech': 'AUTO_NAVIGATOR_RESERVE_SPEECH_USD',
  'audio/transcriptions': 'AUTO_NAVIGATOR_RESERVE_TRANSCRIPTION_USD',
};

function decimal(value, name, decimals = 0) {
  if (value === undefined || value === '') return undefined;
  const pattern = decimals ? /^\d+(?:\.\d{1,6})?$/ : /^\d+$/;
  const units = Math.round(Number(value) * 10 ** decimals);
  if (!pattern.test(value) || !Number.isSafeInteger(units) || units <= 0)
    throw new Error(`Invalid Navigator setting: ${name}.`);
  return units;
}

/** Reserve a local, conservative per-operation allowance before contacting a provider. */
export function createProviderBudget(read, now = Date.now) {
  const requestLimit = decimal(read('AUTO_NAVIGATOR_API_REQUESTS_PER_MINUTE'), 'AUTO_NAVIGATOR_API_REQUESTS_PER_MINUTE');
  const spendLimit = decimal(read('AUTO_NAVIGATOR_SPEND_LIMIT_USD_PER_HOUR'), 'AUTO_NAVIGATOR_SPEND_LIMIT_USD_PER_HOUR', 6);
  const reservations = spendLimit && Object.fromEntries(Object.entries(costs).map(([operation, name]) => {
    const value = decimal(read(name), name, 6);
    if (value === undefined) throw new Error(`Navigator spending limits require ${name}.`);
    return [operation, value];
  }));
  if (!requestLimit && !reservations) return () => undefined;

  let minute = 0;
  let requests = 0;
  let hour = 0;
  let reserved = 0;
  return (operation) => {
    const time = now();
    const nextMinute = Math.floor(time / 60_000);
    const nextHour = Math.floor(time / 3_600_000);
    if (minute !== nextMinute) { minute = nextMinute; requests = 0; }
    if (hour !== nextHour) { hour = nextHour; reserved = 0; }
    if (requestLimit && requests >= requestLimit) return 'NAVIGATOR_RATE_LIMIT';
    const cost = reservations?.[operation] ?? 0;
    if (spendLimit && cost > spendLimit - reserved) return 'NAVIGATOR_BUDGET_EXCEEDED';
    requests++;
    reserved += cost;
  };
}
