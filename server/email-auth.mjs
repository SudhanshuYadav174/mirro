// Managed Neon Auth handles password hashing, email OTP generation,
// delivery, expiration, attempts and verification. Never expose its token.
export function createEmailAuth({ baseUrl, origin, fetcher = fetch }) {
  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' && base.hostname !== 'localhost' && base.hostname !== '127.0.0.1')
    throw new Error('NEON_AUTH_BASE_URL must use HTTPS');
  const trustedOrigin = new URL(origin).origin;
  async function call(path, body) {
    let response;
    try {
      response = await fetcher(base.href.replace(/\/$/, '') + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: trustedOrigin },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw Object.assign(new Error('Email verification service unavailable. Try again shortly.'), {
        status: 503,
      });
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const code = String(result.code || '');
      const e = new Error(
        response.status === 429
          ? 'Too many attempts. Wait a moment and try again.'
          : code === 'EMAIL_NOT_VERIFIED'
            ? 'Verify your email address first.'
            : code === 'INVALID_EMAIL_OR_PASSWORD'
              ? 'Invalid email or password'
              : code.includes('OTP') || code === 'TOO_MANY_ATTEMPTS'
                ? 'Invalid or expired verification code. Request a new code if needed.'
                : response.status >= 500
                  ? 'Email verification service unavailable. Try again shortly.'
                  : 'Unable to complete authentication. Check your details and try again.',
      );
      e.code = code;
      e.status = response.status >= 500 ? 503 : response.status;
      throw e;
    }
    return result;
  }
  return {
    register: (name, email, password) => call('/sign-up/email', { name, email, password }),
    login: (email, password) => call('/sign-in/email', { email, password }),
    verify: (email, otp) => call('/email-otp/verify-email', { email, otp }),
    resend: (email) =>
      call('/email-otp/send-verification-otp', { email, type: 'email-verification' }),
  };
}
