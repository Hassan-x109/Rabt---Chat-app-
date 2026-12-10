export interface QuietHoursConfig {
  enabled: boolean;
  start: string; // HH:mm
  end: string; // HH:mm
  timeZone: string;
}

export interface QuietHoursStatus {
  isQuiet: boolean;
  quietUntil: Date | null;
  quietUntilFormatted: string | null; // HH:mm
}

function parseMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function getLocalTimeParts(date: Date, timeZone: string): { year: number; month: number; day: number; hour: number; minute: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = Number(p.value);
    }
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
  };
}

function computeNextEndOccurrence(now: Date, endMinutes: number, timeZone: string): Date {
  const local = getLocalTimeParts(now, timeZone);
  const currentMinutes = local.hour * 60 + local.minute;
  let diffMinutes = endMinutes - currentMinutes;
  if (diffMinutes <= 0) {
    diffMinutes += 24 * 60;
  }
  // Align seconds/ms cleanly to the target minute boundary
  const nowSeconds = now.getSeconds();
  const nowMs = now.getMilliseconds();
  return new Date(now.getTime() + diffMinutes * 60_000 - nowSeconds * 1000 - nowMs);
}

export function evaluateQuietHours(config: QuietHoursConfig, now: Date = new Date()): QuietHoursStatus {
  if (!config.enabled) {
    return { isQuiet: false, quietUntil: null, quietUntilFormatted: null };
  }

  const startMin = parseMinutes(config.start);
  const endMin = parseMinutes(config.end);
  if (startMin === null || endMin === null || startMin === endMin) {
    return { isQuiet: false, quietUntil: null, quietUntilFormatted: null };
  }

  let tz = config.timeZone || 'Asia/Karachi';
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
  } catch {
    tz = 'Asia/Karachi';
  }

  const local = getLocalTimeParts(now, tz);
  const nowMin = local.hour * 60 + local.minute;

  const isQuiet =
    startMin < endMin
      ? nowMin >= startMin && nowMin < endMin
      : nowMin >= startMin || nowMin < endMin;

  if (!isQuiet) {
    return { isQuiet: false, quietUntil: null, quietUntilFormatted: null };
  }

  const quietUntil = computeNextEndOccurrence(now, endMin, tz);
  return {
    isQuiet: true,
    quietUntil,
    quietUntilFormatted: config.end,
  };
}
