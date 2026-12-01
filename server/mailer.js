/**
 * Transactional email.
 *
 * SquadUp sends account emails through a provider when one is configured.
 * Supported today: Resend (RESEND_API_KEY + MAIL_FROM).
 * When no provider is configured the message is written to the server log and
 * the caller receives { delivered: false } so the UI can be honest about it.
 */

export const mailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);

export function mailStatus() {
  return {
    configured: mailConfigured(),
    provider: mailConfigured() ? 'resend' : null,
    fromAddress: process.env.MAIL_FROM || null,
  };
}

export async function sendMail({ to, subject, text, html }) {
  if (!mailConfigured()) {
    console.log(`[mail:not-configured] to=${to} subject="${subject}"\n${text}`);
    return { delivered: false, reason: 'not_configured' };
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.MAIL_FROM,
        to: [to],
        subject,
        text,
        html,
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error(`[mail] provider error ${response.status}: ${detail.slice(0, 300)}`);
      return { delivered: false, reason: 'provider_error' };
    }
    return { delivered: true };
  } catch (err) {
    console.error('[mail] request failed', err.message);
    return { delivered: false, reason: 'network_error' };
  }
}

export function appUrl(req) {
  const configured = process.env.APP_URL;
  if (configured) return configured.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto']?.split(',')[0]?.trim() || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}
