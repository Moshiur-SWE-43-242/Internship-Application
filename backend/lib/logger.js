'use strict';

const SENSITIVE_KEY_RE = /(pass|password|secret|token|cookie|authorization|otp|code|smtp_pass|apikey|api_key|mfa)/i;
const OTP_TEXT_RE = /\b\d{6}\b/g;

function redactValue(key, value) {
  if (value === null || value === undefined) return value;
  if (SENSITIVE_KEY_RE.test(String(key || ''))) return '[REDACTED]';
  if (typeof value === 'string') {
    // Avoid accidentally logging bearer tokens or raw 6-digit OTPs in free text
    if (/otp|verification\s*code|reset\s*code/i.test(value)) {
      return value.replace(OTP_TEXT_RE, '[OTP-REDACTED]');
    }
    return value.length > 1000 ? `${value.slice(0, 1000)}…[truncated]` : value;
  }
  if (Array.isArray(value)) return value.slice(0, 30).map((item) => redactValue(key, item));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = redactValue(k, v);
    }
    return out;
  }
  return value;
}

function writeLog(level, message, meta = {}) {
  const safeMeta = redactValue('', meta);
  const safeMsg = typeof message === 'string' && /otp|verification\s*code|password/i.test(message)
    ? message.replace(OTP_TEXT_RE, '[OTP-REDACTED]')
    : String(message);

  const entry = {
    ts: new Date().toISOString(),
    level,
    msg: safeMsg,
    ...(safeMeta && typeof safeMeta === 'object' ? safeMeta : {}),
  };

  if (process.env.NODE_ENV === 'test' && process.env.TEST_LOGS !== 'true' && level !== 'error') {
    return;
  }

  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

module.exports = {
  info: (msg, meta) => writeLog('info', msg, meta),
  warn: (msg, meta) => writeLog('warn', msg, meta),
  error: (msg, meta) => writeLog('error', msg, meta),
  redactValue,
};
