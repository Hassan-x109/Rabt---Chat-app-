import assert from 'node:assert/strict';
import { scamDetector } from './scamDetector.ts';
import { looksLikeOtpLeak } from './otpLeakDetector.ts';
import { evaluateQuietHours } from './quietHours.ts';
import { computeMessageDeliveryState, getPolymorphicMessagePreview } from './receiptStatus.ts';
import { validateUploadedFile } from './mediaPolicy.ts';

function runAllTests() {
  // 1. ScamDetectorTest
  {
    const bisp = scamDetector.evaluate(
      'Mubarak ho! Aap BISP qurandazi mein 25000 Rs jeet gaye hain. Apna CNIC number bhejein',
      0
    );
    assert.equal(bisp.score, 100);
    assert.equal(bisp.shouldWarn, true);
    assert.equal(bisp.reasons.length, 3);

    const romanOtp = scamDetector.evaluate('bhai jo code aya hai wo code bhejo', 0);
    assert.equal(romanOtp.shouldWarn, true);

    const fakeJazz = scamDetector.evaluate('Claim at https://jazzcash-bonus-claim.xyz/win', 0);
    assert.equal(fakeJazz.score >= 40, true);
    assert.equal(fakeJazz.reasons.some((r) => r.includes('unofficial domain')), true);

    const officialJazz = scamDetector.evaluate('Check https://www.jazzcash.com.pk/offers', 0);
    assert.equal(officialJazz.score, 30);
    assert.equal(officialJazz.shouldWarn, false);

    const normal = scamDetector.evaluate('kal assignment submit karni hai', 0);
    assert.equal(normal.score, 0);
    assert.equal(normal.shouldWarn, false);

    const established = scamDetector.evaluate('code bhejo jaldi', 10);
    assert.equal(established.score, 25); // 50 halved for > 3 days
    assert.equal(established.shouldWarn, false);
  }

  // 2. OtpLeakDetectorTest
  {
    assert.equal(looksLikeOtpLeak('482913'), true);
    assert.equal(looksLikeOtpLeak('my otp is 5521'), true);
    assert.equal(looksLikeOtpLeak('code 4829'), true);
    assert.equal(looksLikeOtpLeak('میرا OTP ہے 5508'), true);
    assert.equal(looksLikeOtpLeak('میرا او ٹی پی کوڈ ۵۵۰۸ ہے جلدی لکھ لیں'), true);
    assert.equal(looksLikeOtpLeak('my otp is 5 5 0 8'), true);
    assert.equal(looksLikeOtpLeak('call 03001234567'), false);
    assert.equal(looksLikeOtpLeak('meet at room 1203 tomorrow after the lab'), false);
    assert.equal(looksLikeOtpLeak('12345-1234567-1'), false);
  }

  // 3. QuietHoursTest (23:00-07:00 Asia/Karachi = UTC+05:00)
  {
    const cfg = { enabled: true, start: '23:00', end: '07:00', timeZone: 'Asia/Karachi' };
    // 23:30 PKT = 18:30 UTC
    const at2330 = new Date('2026-12-08T18:30:00Z');
    assert.equal(evaluateQuietHours(cfg, at2330).isQuiet, true);
    assert.equal(evaluateQuietHours(cfg, at2330).quietUntilFormatted, '07:00');

    // 06:00 PKT = 01:00 UTC
    const at0600 = new Date('2026-12-08T01:00:00Z');
    assert.equal(evaluateQuietHours(cfg, at0600).isQuiet, true);

    // 22:59 PKT = 17:59 UTC
    const at2259 = new Date('2026-12-08T17:59:00Z');
    assert.equal(evaluateQuietHours(cfg, at2259).isQuiet, false);

    // 07:00 PKT = 02:00 UTC (exact end boundary is NOT quiet)
    const at0700 = new Date('2026-12-08T02:00:00Z');
    assert.equal(evaluateQuietHours(cfg, at0700).isQuiet, false);

    // Same-day window 13:00-15:00 PKT (08:00-10:00 UTC)
    const dayCfg = { enabled: true, start: '13:00', end: '15:00', timeZone: 'Asia/Karachi' };
    assert.equal(evaluateQuietHours(dayCfg, new Date('2026-12-08T09:00:00Z')).isQuiet, true);
    assert.equal(evaluateQuietHours(dayCfg, new Date('2026-12-08T11:00:00Z')).isQuiet, false);

    // Disabled
    assert.equal(evaluateQuietHours({ ...cfg, enabled: false }, at2330).isQuiet, false);
  }

  // 4. ReceiptStatusTest
  {
    const t1 = new Date('2026-12-08T10:00:00Z');
    const t0 = new Date('2026-12-08T09:00:00Z');
    const t2 = new Date('2026-12-08T10:05:00Z');

    assert.equal(
      computeMessageDeliveryState(
        { status: 'SCHEDULED', senderId: 'u1', sentAt: null },
        []
      ),
      'SCHEDULED'
    );
    assert.equal(
      computeMessageDeliveryState(
        { status: 'SENT', senderId: 'u1', sentAt: t1 },
        [{ userId: 'u2', lastDeliveredAt: t0, lastReadAt: t0 }]
      ),
      'SENT'
    );
    assert.equal(
      computeMessageDeliveryState(
        { status: 'SENT', senderId: 'u1', sentAt: t1 },
        [{ userId: 'u2', lastDeliveredAt: t2, lastReadAt: t0 }]
      ),
      'DELIVERED'
    );
    assert.equal(
      computeMessageDeliveryState(
        { status: 'SENT', senderId: 'u1', sentAt: t1 },
        [{ userId: 'u2', lastDeliveredAt: t2, lastReadAt: t2 }]
      ),
      'READ'
    );

    assert.equal(getPolymorphicMessagePreview({ kind: 'IMAGE', content: 'cap', deleted: false }), '📷 Photo');
    assert.equal(getPolymorphicMessagePreview({ kind: 'AUDIO', content: '', deleted: false }), '🎤 Audio');
    assert.equal(getPolymorphicMessagePreview({ kind: 'TEXT', content: 'secret', deleted: true }), 'This message was deleted');
  }

  // 5. MediaPolicyTest
  {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    assert.equal(validateUploadedFile(jpeg, 'IMAGE').valid, true);

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(validateUploadedFile(png, 'IMAGE').valid, true);

    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00]);
    assert.equal(validateUploadedFile(webm, 'AUDIO').valid, true);

    const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00]);
    assert.equal(validateUploadedFile(mp3, 'AUDIO').valid, true);

    // Executable MZ header renamed as photo must be rejected
    const exeRenamed = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    const res = validateUploadedFile(exeRenamed, 'IMAGE');
    assert.equal(res.valid, false);
    assert.equal(res.errorCode, 'UNSUPPORTED_FILE');
  }

  console.log('All SRS domain unit tests passed (ScamDetector, OtpLeakDetector, QuietHours, ReceiptStatus, MediaPolicy).');
}

runAllTests();
