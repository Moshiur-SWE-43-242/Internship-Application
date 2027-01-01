'use strict';

const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { getCollection, getSettings, getSmtp } = require('./db');
const { enqueueEmail } = require('./queue');
const logger = require('./logger');

const SENSITIVE_CATEGORIES = new Set(['otp_verification', 'password_reset', 'mfa_code']);

function describeSmtpFailure(error) {
  const code = String(error.code || '').toUpperCase();
  const responseCode = Number(error.responseCode || error.smtpResponseCode);
  if (code === 'EAUTH' || [534, 535, 538].includes(responseCode)) {
    return 'SMTP authentication failed. Check the SMTP username and App Password; for Gmail, use an App Password for that account.';
  }
  if (['ECONNECTION', 'ECONNREFUSED', 'ESOCKET', 'ETIMEDOUT', 'EDNS'].includes(code)) {
    return `Could not connect to SMTP (${code}). Check the host, port, and TLS setting. Gmail uses smtp.gmail.com:465 with SSL/TLS on, or port 587 with SSL/TLS off.`;
  }
  if ([550, 553].includes(responseCode)) {
    return 'The SMTP server rejected the sender or recipient. Check that From Email is authorized for the SMTP account and that the recipient is valid.';
  }
  if (responseCode >= 500) {
    return `The SMTP server rejected delivery (response ${responseCode}). Check the provider account and sender restrictions.`;
  }
  return `SMTP delivery failed${code ? ` (${code})` : ''}. Check the SMTP host, port, TLS setting, credentials, and provider logs.`;
}

const esc = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function isSmtpConfigured(smtp) {
  return Boolean(smtp && smtp.enabled && smtp.host && smtp.user && smtp.pass);
}

function buildEmailWrapper({ preheader, title, bodyHtml, settings }) {
  const company = esc(settings.companyName || 'M-Square Devs');
  const tagline = esc(settings.tagline || 'Innovating Ideas. Building Solutions. Empowering Futures.');
  const official = esc(settings.officialEmail || 'm2devs.official@gmail.com');
  const support = esc(settings.supportEmail || 'm2devs.support@gmail.com');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${esc(title)}</title>
</head>
<body style="margin:0;padding:0;background:#eef3fa;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eef3fa;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #d7e2f0;">
          <tr>
            <td style="background:linear-gradient(135deg,#060d20 0%,#0b1f3a 55%,#122f5e 100%);padding:28px 32px;border-bottom:3px solid #06b6d4;">
              <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#22d3ee;margin-bottom:6px;">
                ${company} • Internship Recruitment 2026
              </div>
              <h1 style="margin:0;font-size:22px;font-weight:800;color:#ffffff;line-height:1.25;">${esc(title)}</h1>
              <div style="margin-top:6px;font-size:12.5px;color:#cbd5e1;">${tagline}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 32px 26px;font-size:14.5px;line-height:1.65;color:#334155;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="background:#f4f7fc;padding:20px 32px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.6;">
              <strong style="color:#0b1f3a;">${company}</strong> — Software Development &amp; Digital Solutions<br />
              Official Contact: <a href="mailto:${official}" style="color:#2563eb;text-decoration:none;font-weight:600;">${official}</a>
              &nbsp;|&nbsp;
              Support: <a href="mailto:${support}" style="color:#2563eb;text-decoration:none;font-weight:600;">${support}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildOtpEmail({ firstName, fullName, code, settings, purpose = 'email_verify' }) {
  const greetingName = firstName || String(fullName || 'Applicant').trim().split(/\s+/)[0] || 'Applicant';
  const safeName = esc(greetingName);
  const isReset = purpose === 'password_reset';
  const title = isReset ? 'Password Reset Verification' : 'Verify Your Email Address';
  const intro = isReset
    ? `We received a request to reset the password for your <strong>${esc(settings.companyName || 'M-Square Devs')}</strong> account. Enter the 6-digit verification code below to proceed:`
    : `Thank you for creating an account with <strong>${esc(settings.companyName || 'M-Square Devs')}</strong>. Enter the 6-digit verification code below to verify your email:`;

  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:15.5px;color:#0b1f3a;">Hi <strong>${safeName}</strong>,</p>
    <p style="margin:0 0 18px;">${intro}</p>
    <div style="text-align:center;margin:24px 0;">
      <div style="display:inline-block;background:#0b1f3a;border:2px solid #06b6d4;border-radius:14px;padding:18px 34px;letter-spacing:10px;font-size:32px;font-weight:800;color:#22d3ee;font-family:'Courier New',monospace;">
        ${esc(code)}
      </div>
    </div>
    <p style="margin:0 0 12px;font-size:13.5px;color:#475569;text-align:center;">
      This code expires in <strong>5 minutes</strong> and can only be used once.
    </p>
    <div style="margin:22px 0 0;padding:14px 16px;background:#f8fafc;border-left:4px solid #2563eb;border-radius:8px;font-size:12.5px;color:#475569;">
      <strong>Security Notice:</strong> Never share this code with anyone. If you did not request this, safely ignore this email or contact
      <a href="mailto:${esc(settings.supportEmail)}" style="color:#2563eb;text-decoration:none;">${esc(settings.supportEmail)}</a>.
    </div>
    <p style="margin:22px 0 0;color:#0b1f3a;">Best regards,<br /><strong>${esc(settings.companyName)} Recruitment Team</strong></p>
  `;

  // IMPORTANT: Never place the OTP code inside the email subject line (subjects are logged & indexed).
  return {
    subject: isReset
      ? 'M-Square Devs — Password Reset Code'
      : 'M-Square Devs — Email Verification Code',
    html: buildEmailWrapper({
      preheader: isReset ? 'Your M-Square Devs password reset code.' : 'Your M-Square Devs email verification code.',
      title,
      bodyHtml,
      settings,
    }),
    text: `Hi ${greetingName},\n\nYour M-Square Devs 6-digit code is: ${code}\n\nThis code expires in 5 minutes and can only be used once.\n\nSupport: ${settings.supportEmail}`,
  };
}

function buildApplicationReceivedEmail({ firstName, fullName, application, roleSpec, settings }) {
  const greetingName = firstName || String(fullName || 'Applicant').trim().split(/\s+/)[0] || 'Applicant';
  const safeName = esc(greetingName);
  const reqItems = (roleSpec?.requirements || []).map((r) => `<li style="margin:0 0 6px;">${esc(r)}</li>`).join('');
  const respItems = (roleSpec?.responsibilities || []).map((r) => `<li style="margin:0 0 6px;">${esc(r)}</li>`).join('');
  const toolBadges = (roleSpec?.tools || [])
    .map((t) => `<span style="display:inline-block;background:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:999px;margin:2px 4px 2px 0;">${esc(t)}</span>`)
    .join('');

  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:15.5px;color:#0b1f3a;">Hi <strong>${safeName}</strong>,</p>
    <p style="margin:0 0 18px;">
      Thank you for applying to <strong>${esc(settings.companyName)} ${esc(settings.recruitmentTitle)}</strong>!
      We have successfully received your application.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fbff;border:1px solid #cbd5e1;border-radius:12px;margin:0 0 20px;overflow:hidden;">
      <tr><td style="background:#0b1f3a;padding:12px 18px;color:#22d3ee;font-size:12px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;">Application Summary</td></tr>
      <tr>
        <td style="padding:14px 18px;font-size:13.5px;color:#1e293b;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="4">
            <tr><td style="color:#64748b;width:40%;">Reference ID:</td><td><strong style="color:#0b1f3a;font-family:'Courier New',monospace;">${esc(application.refId)}</strong></td></tr>
            <tr><td style="color:#64748b;">Position Applied:</td><td><strong style="color:#2563eb;">${esc(application.positionTitle)}</strong></td></tr>
            <tr><td style="color:#64748b;">Form Version:</td><td><strong>v${esc(application.formVersion || 1)}</strong></td></tr>
            <tr><td style="color:#64748b;">Academic System:</td><td><strong>${esc(application.academicSystemLabel || '—')}</strong></td></tr>
            <tr><td style="color:#64748b;">Study Year / Semester:</td><td><strong>${esc(application.studyYear || '—')} / ${esc(application.semester || '—')}</strong></td></tr>
            <tr><td style="color:#64748b;">Program Terms:</td><td>${esc(settings.recruitmentType)} • ${esc(settings.internshipType)} • ${esc(settings.internshipDuration)} (${esc(settings.weeklyCommitment)})</td></tr>
          </table>
        </td>
      </tr>
    </table>
    <div style="margin:0 0 18px;padding:16px 18px;border:1px solid #bae6fd;background:#f0f9ff;border-radius:12px;">
      <h2 style="margin:0 0 8px;font-size:15px;color:#0b1f3a;">Role Requirements — ${esc(roleSpec?.title || application.positionTitle)}</h2>
      <p style="margin:0 0 10px;font-size:13px;color:#334155;">${esc(roleSpec?.overview || '')}</p>
      <div style="font-size:12px;font-weight:800;text-transform:uppercase;color:#0891b2;margin:10px 0 6px;">Key Requirements</div>
      <ul style="margin:0 0 12px;padding-left:18px;font-size:13px;color:#334155;">${reqItems}</ul>
      ${respItems ? `<div style="font-size:12px;font-weight:800;text-transform:uppercase;color:#0891b2;margin:10px 0 6px;">Core Responsibilities</div><ul style="margin:0 0 12px;padding-left:18px;font-size:13px;color:#334155;">${respItems}</ul>` : ''}
      ${toolBadges ? `<div style="font-size:12px;font-weight:800;text-transform:uppercase;color:#0891b2;margin:10px 0 6px;">Tools &amp; Technologies</div><div>${toolBadges}</div>` : ''}
    </div>
    <div style="margin:0 0 18px;padding:12px 15px;background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;font-size:12.5px;color:#92400e;">
      <strong>Reminder:</strong> ${esc(settings.unpaidNotice)}
    </div>
    <p style="margin:18px 0 0;color:#0b1f3a;">Stay connected with <strong>${esc(settings.companyName)}</strong>.<br /><em>${esc(settings.tagline)}</em></p>
  `;

  return {
    subject: `Application Received (${application.refId}) — ${application.positionTitle} | M-Square Devs`,
    html: buildEmailWrapper({
      preheader: `Hi ${greetingName}, we received your application (${application.refId}) for ${application.positionTitle}.`,
      title: 'Application Received!',
      bodyHtml,
      settings,
    }),
    text: `Hi ${greetingName},\n\nThank you for applying to ${settings.companyName} ${settings.recruitmentTitle}!\nReference ID: ${application.refId}\nPosition: ${application.positionTitle}\nProgram: ${settings.recruitmentType} | ${settings.internshipType} | ${settings.internshipDuration}\nOfficial Contact: ${settings.officialEmail}\nSupport: ${settings.supportEmail}`,
  };
}

function buildNotificationEmail({ firstName, subject, messageBody, settings, title = 'Application Update' }) {
  const safeName = esc(firstName || 'Applicant');
  const safeBody = esc(messageBody || '').replace(/\n/g, '<br />');
  return {
    subject: String(subject || 'Update from M-Square Devs').slice(0, 180),
    html: buildEmailWrapper({
      preheader: String(subject || 'Update from M-Square Devs'),
      title,
      bodyHtml: `<p style="margin:0 0 14px;font-size:15.5px;color:#0b1f3a;">Hi <strong>${safeName}</strong>,</p><div style="margin:0 0 16px;">${safeBody}</div><p style="margin:18px 0 0;color:#0b1f3a;">Best regards,<br /><strong>${esc(settings.companyName)} Recruitment Team</strong></p>`,
      settings,
    }),
    text: `Hi ${firstName || 'Applicant'},\n\n${messageBody}\n\n— ${settings.companyName} Recruitment Team`,
  };
}

/**
 * Delivers an email directly via SMTP and records ONLY safe metadata in `outbox`.
 * CRITICAL SECURITY FIX: Sensitive categories (OTP, password reset, MFA) NEVER store HTML or codes!
 */
async function sendMailDirect({ to, subject, html, text, category = 'general', recipientName = '' }) {
  const [smtp, settings] = await Promise.all([getSmtp(), getSettings()]);
  if (!isSmtpConfigured(smtp)) {
    return {
      status: 'not_configured',
      error: 'Email delivery is not configured. Ask an administrator to configure SMTP.',
      mode: 'not_configured',
    };
  }

  const fromName = smtp.fromName || `${settings.companyName || 'M-Square Devs'} Recruitment`;
  const fromEmail = category === 'application_received'
    ? settings.supportEmail || 'm2devs.support@gmail.com'
    : smtp.fromEmail || settings.supportEmail || 'm2devs.official@gmail.com';
  const entryId = crypto.randomUUID();
  const sentAt = new Date().toISOString();

  let status = 'sent_smtp';
  let error = null;

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: Number(smtp.port || 465),
      secure: Boolean(smtp.secure),
      auth: { user: smtp.user, pass: smtp.pass },
    });
    await transporter.sendMail({ from: `"${fromName}" <${fromEmail}>`, to, subject, html, text });
  } catch (err) {
    status = 'failed_smtp';
    error = describeSmtpFailure(err);
    logger.error('SMTP delivery failed', {
      category,
      toDomain: String(to).split('@')[1] || '',
      smtpErrorType: String(err.code || 'unknown'),
      smtpResponseCode: Number(err.responseCode || err.smtpResponseCode) || undefined,
    });
  }

  const isSensitive = SENSITIVE_CATEGORIES.has(category);
  const record = {
    _id: entryId,
    id: entryId,
    to,
    recipientName,
    subject: isSensitive ? '[Redacted Security Email]' : subject,
    category,
    status,
    error,
    sentAt,
    redacted: isSensitive,
  };
  // Never store HTML/codes for OTP, password reset, or MFA emails
  if (!isSensitive && html) {
    record.html = html;
  }

  const outbox = getCollection('outbox');
  await outbox.insertOne(record);
  const expired = await outbox.find({}, { projection: { _id: 1 } }).sort({ sentAt: -1 }).skip(500).toArray();
  if (expired.length) {
    await outbox.deleteMany({ _id: { $in: expired.map((e) => e._id) } });
  }

  return { status, error, outboxId: entryId, mode: 'smtp' };
}

async function sendMail(payload) {
  return enqueueEmail(payload, sendMailDirect);
}

module.exports = {
  isSmtpConfigured,
  describeSmtpFailure,
  buildOtpEmail,
  buildApplicationReceivedEmail,
  buildNotificationEmail,
  sendMailDirect,
  sendMail,
};
