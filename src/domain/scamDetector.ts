export interface RuleHit {
  rule: string;
  score: number;
  reason: string;
}

export interface ScamEvaluation {
  score: number;
  reasons: string[];
  shouldWarn: boolean;
}

export interface ScamRule {
  check(text: string): RuleHit | null;
}

abstract class PatternRule implements ScamRule {
  protected abstract readonly ruleName: string;
  protected abstract readonly score: number;
  protected abstract readonly reason: string;
  protected abstract readonly patterns: RegExp[];

  check(text: string): RuleHit | null {
    for (const pattern of this.patterns) {
      if (pattern.test(text)) {
        return {
          rule: this.ruleName,
          score: this.score,
          reason: this.reason,
        };
      }
    }
    return null;
  }
}

export class OtpRequestRule extends PatternRule {
  protected readonly ruleName = 'OtpRequestRule';
  protected readonly score = 50;
  protected readonly reason = 'Asks for a one-time code (OTP). Never share codes with anyone.';
  protected readonly patterns = [
    /\botp\b/i,
    /\bone[\s-]+time[\s-]+code\b/i,
    /\bverification[\s-]+code\b/i,
    /\bpin[\s-]+code\b/i,
    /\bcode\s+(?:bhej|bhejo|bhejein|send|share|bata|batao|dein|do)\b/i,
    /\b(?:send|share|bhej|bhejo|bata|batao)\s+(?:me\s+|the\s+|your\s+|apna\s+)?(?:otp|code|pin)\b/i,
    /\bjo\s+code\s+aya\b/i,
    /کوڈ/,
  ];
}

export class MoneyRequestRule extends PatternRule {
  protected readonly ruleName = 'MoneyRequestRule';
  protected readonly score = 30;
  protected readonly reason = 'Asks for money or a mobile-wallet transfer.';
  protected readonly patterns = [
    /\beasypaisa\b/i,
    /\bjazzcash\b/i,
    /\bsadapay\b/i,
    /\bnayapay\b/i,
    /\braast\b/i,
    /\bbank\s+transfer\b/i,
    /\bsend\s+money\b/i,
    /\bpaise\s+bhej/i,
    /\b(?:rs\.?\s*\d[\d,]*|\d[\d,]*\s*(?:rs\.?|rupay|rupees|pkr))\b/i,
  ];
}

export class PrizeScamRule extends PatternRule {
  protected readonly ruleName = 'PrizeScamRule';
  protected readonly score = 40;
  protected readonly reason = 'Promises a prize, lottery or government payment.';
  protected readonly patterns = [
    /\bbisp\b/i,
    /\bbenazir\s+income\b/i,
    /\behsaas\b/i,
    /\blucky\s+draw\b/i,
    /\blottery\b/i,
    /\bqurandazi\b/i,
    /\binaam\b/i,
    /\byou\s+have\s+won\b/i,
    /\bjeet\s+gaye\b/i,
  ];
}

export class UrgencyRule extends PatternRule {
  protected readonly ruleName = 'UrgencyRule';
  protected readonly score = 20;
  protected readonly reason = 'Creates panic or urgency.';
  protected readonly patterns = [
    /\barrested\b/i,
    /\bgiraftar\b/i,
    /\bpolice\s+station\b/i,
    /\baccident\b/i,
    /\b(?:account|sim)\s+will\s+be\s+blocked\b/i,
    /\burgent\b/i,
    /\bforan\b/i,
    /\bfia\s+officer\b/i,
  ];
}

export class CnicRequestRule extends PatternRule {
  protected readonly ruleName = 'CnicRequestRule';
  protected readonly score = 40;
  protected readonly reason = 'Asks for a CNIC number or ID card photo.';
  protected readonly patterns = [
    /\bcnic\s+number\b/i,
    /\bid\s+card\s+ki\s+photo\b/i,
    /\bshanakhti\s+card\b/i,
    /\b\d{5}-\d{7}-\d\b/,
  ];
}

const URL_SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  'cutt.ly',
  'rb.gy',
  't.ly',
  'is.gd',
  'goo.gl',
]);

const OFFICIAL_BRAND_DOMAINS: Record<string, string[]> = {
  jazzcash: ['jazzcash.com.pk'],
  easypaisa: ['easypaisa.com.pk'],
  hbl: ['hbl.com', 'hbl.com.pk'],
  meezan: ['meezanbank.com', 'meezanbank.pk'],
  ubl: ['ubldigital.com', 'ubl.com.pk'],
  bisp: ['bisp.gov.pk'],
  ehsaas: ['pass.gov.pk', 'ehsaas.gov.pk'],
  nadra: ['nadra.gov.pk'],
  sadapay: ['sadapay.pk'],
  nayapay: ['nayapay.com'],
};

export class SuspiciousLinkRule implements ScamRule {
  private readonly urlRegex = /https?:\/\/[^\s/$.?#].[^\s]*/gi;

  check(text: string): RuleHit | null {
    const matches = text.match(this.urlRegex);
    if (!matches) return null;

    for (const rawUrl of matches) {
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        continue;
      }

      const host = parsed.hostname.toLowerCase();
      const pathname = parsed.pathname.toLowerCase();

      if (URL_SHORTENERS.has(host)) {
        return {
          rule: 'SuspiciousLinkRule',
          score: 40,
          reason: `Contains shortened link (${host}) hiding the real destination.`,
        };
      }

      if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
        return {
          rule: 'SuspiciousLinkRule',
          score: 40,
          reason: `Links directly to a raw IP address (${host}) instead of a verified domain.`,
        };
      }

      if (host.includes('xn--')) {
        return {
          rule: 'SuspiciousLinkRule',
          score: 40,
          reason: `Contains look-alike punycode domain (${host}).`,
        };
      }

      if (pathname.endsWith('.apk') || rawUrl.toLowerCase().includes('.apk')) {
        return {
          rule: 'SuspiciousLinkRule',
          score: 40,
          reason: 'Links to an Android .apk download, which can install malware.',
        };
      }

      for (const [brand, officialDomains] of Object.entries(OFFICIAL_BRAND_DOMAINS)) {
        if (host.includes(brand)) {
          const isOfficial = officialDomains.some(
            (official) => host === official || host.endsWith(`.${official}`)
          );
          if (!isOfficial) {
            return {
              rule: 'SuspiciousLinkRule',
              score: 40,
              reason: `Uses "${brand}" on an unofficial domain (${host}).`,
            };
          }
        }
      }
    }

    return null;
  }
}

export class ScamDetector {
  private readonly rules: ScamRule[] = [
    new OtpRequestRule(),
    new MoneyRequestRule(),
    new PrizeScamRule(),
    new UrgencyRule(),
    new CnicRequestRule(),
    new SuspiciousLinkRule(),
  ];

  evaluate(text: string, conversationAgeDays = 0): ScamEvaluation {
    if (!text || !text.trim()) {
      return { score: 0, reasons: [], shouldWarn: false };
    }

    let rawTotal = 0;
    const reasons: string[] = [];

    for (const rule of this.rules) {
      const hit = rule.check(text);
      if (hit) {
        rawTotal += hit.score;
        reasons.push(hit.reason);
      }
    }

    // Halves total if conversation is older than 3 days (established contact)
    const adjusted = conversationAgeDays > 3 ? Math.floor(rawTotal / 2) : rawTotal;
    const score = Math.min(100, adjusted);

    return {
      score,
      reasons,
      shouldWarn: score >= 50,
    };
  }
}

export const scamDetector = new ScamDetector();
