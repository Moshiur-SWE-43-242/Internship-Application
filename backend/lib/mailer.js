'use strict';

const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { getCollection, getSettings, getSmtp } = require('./db');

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
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #d7e2f0;box-shadow:0 8px 28px rgba(11,31,58,0.08);">
          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#060d20 0%,#0b1f3a 55%,#122f5e 100%);padding:28px 32px;border-bottom:3px solid #06b6d4;">
              <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#22d3ee;margin-bottom:6px;">
                ${company} • Internship Recruitment 2026
              </div>
              <h1 style="margin:0;font-size:22px;font-weight:800;color:#ffffff;line-height:1.25;">${esc(title)}</h1>
              <div style="margin-top:6px;font-size:12.5px;color:#cbd5e1;">${tagline}</div>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:30px 32px 26px;font-size:14.5px;line-height:1.65;color:#334155;">
              ${bodyHtml}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background:#f4f7fc;padding:20px 32px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.6;">
              <strong style="color:#0b1f3a;">${company}</strong> — Software Development &amp; Digital Solutions<br />
              Official Contact: <a href="mailto:${official}" style="color:#2563eb;text-decoration:none;font-weight:600;">${official}</a>
              &nbsp;|&nbsp;
              Support: <a href="mailto:${support}" style="color:#2563eb;text-decoration:none;font-weight:600;">${support}</a><br />
              <span style="color:#94a3b8;font-size:11px;">This is an automated message from the ${company} Recruitment Portal.</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildOtpEmail({ fullName, code, settings }) {
  const safeName = esc(fullName || 'Applicant');
  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:15.5px;color:#0b1f3a;">Hi <strong>${safeName}</strong>,</p>
    <p style="margin:0 0 18px;">
      Thank you for creating an account with <strong>${esc(settings.companyName || 'M-Square Devs')}</strong>.
      To verify your email address and unlock your Internship Recruitment 2026 application, please enter the 6-digit verification code below:
    </p>
    <div style="text-align:center;margin:24px 0;">
      <div style="display:inline-block;background:linear-gradient(135deg,#0b1f3a 0%,#16325c 100%);border:2px solid #06b6d4;border-radius:14px;padding:18px 34px;letter-spacing:10px;font-size:32px;font-weight:800;color:#22d3ee;font-family:'Courier New',monospace;">
        ${esc(code)}
      </div>
    </div>
    <p style="margin:0 0 12px;font-size:13.5px;color:#475569;text-align:center;">
      This verification code will expire in <strong>15 minutes</strong>.
    </p>
    <div style="margin:22px 0 0;padding:14px 16px;background:#f8fafc;border-left:4px solid #2563eb;border-radius:8px;font-size:12.5px;color:#475569;">
      <strong>Security Note:</strong> Never share this code with anyone. If you did not request this verification email, you can safely ignore it or contact support at
      <a href="mailto:${esc(settings.supportEmail)}" style="color:#2563eb;text-decoration:none;">${esc(settings.supportEmail)}</a>.
    </div>
    <p style="margin:22px 0 0;color:#0b1f3a;">Best regards,<br /><strong>${esc(settings.companyName)} Recruitment Team</strong></p>
  `;

  return {
    subject: `${code} is your M-Square Devs Verification Code`,
    html: buildEmailWrapper({
      preheader: `Hi ${fullName || 'Applicant'}, your 6-digit M-Square Devs verification code is ${code}.`,
      title: 'Verify Your Email Address',
      bodyHtml,
      settings,
    }),
    text: `Hi ${fullName || 'Applicant'},\n\nYour M-Square Devs 6-digit verification code is: ${code}\n\nThis code expires in 15 minutes.\n\nIf you did not request this, contact ${settings.supportEmail}.\n\n— ${settings.companyName} Recruitment Team`,
  };
}

function buildApplicationReceivedEmail({ fullName, application, roleSpec, settings }) {
  const applicantName = fullName || 'Applicant';
  const safeName = esc(applicantName);
  const reqItems = (roleSpec?.requirements || [])
    .map((r) => `<li style="margin:0 0 6px;">${esc(r)}</li>`)
    .join('');
  const respItems = (roleSpec?.responsibilities || [])
    .map((r) => `<li style="margin:0 0 6px;">${esc(r)}</li>`)
    .join('');
  const toolBadges = (roleSpec?.tools || [])
    .map((t) => `<span style="display:inline-block;background:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:999px;margin:2px 4px 2px 0;">${esc(t)}</span>`)
    .join('');

  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:15.5px;color:#0b1f3a;">Hi <strong>${safeName}</strong>,</p>
    <p style="margin:0 0 18px;">
      Thank you for applying to <strong>${esc(settings.companyName)} ${esc(settings.recruitmentTitle)}</strong>!
      We have successfully received your application for the position below.
    </p>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fbff;border:1px solid #cbd5e1;border-radius:12px;margin:0 0 20px;overflow:hidden;">
      <tr>
        <td style="background:#0b1f3a;padding:12px 18px;color:#22d3ee;font-size:12px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;">
          Application Summary
        </td>
      </tr>
      <tr>
        <td style="padding:14px 18px;font-size:13.5px;color:#1e293b;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="4">
            <tr><td style="color:#64748b;width:40%;">Reference ID:</td><td><strong style="color:#0b1f3a;font-family:'Courier New',monospace;">${esc(application.refId)}</strong></td></tr>
            <tr><td style="color:#64748b;">Position Applied:</td><td><strong style="color:#2563eb;">${esc(application.positionTitle)}</strong></td></tr>
            <tr><td style="color:#64748b;">Academic System:</td><td><strong>${esc(application.academicSystemLabel || '—')}</strong></td></tr>
            <tr><td style="color:#64748b;">Study Year / Semester:</td><td><strong>${esc(application.studyYear || '—')} / ${esc(application.semester || '—')}</strong></td></tr>
            <tr><td style="color:#64748b;">Submitted CV:</td><td><strong>${esc(application.cvFileName || '—')}</strong></td></tr>
            <tr><td style="color:#64748b;">Program Terms:</td><td>${esc(settings.recruitmentType)} • ${esc(settings.internshipType)} • ${esc(settings.internshipDuration)} (${esc(settings.weeklyCommitment)})</td></tr>
          </table>
        </td>
      </tr>
    </table>

    <div style="margin:0 0 18px;padding:16px 18px;border:1px solid #bae6fd;background:#f0f9ff;border-radius:12px;">
      <h2 style="margin:0 0 8px;font-size:15px;color:#0b1f3a;">Role Requirements — ${esc(roleSpec?.title || application.positionTitle)}</h2>
      <p style="margin:0 0 10px;font-size:13px;color:#334155;">${esc(roleSpec?.overview || '')}</p>
      <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:#0891b2;margin:10px 0 6px;">Key Requirements</div>
      <ul style="margin:0 0 12px;padding-left:18px;font-size:13px;color:#334155;">${reqItems}</ul>
      ${respItems ? `<div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:#0891b2;margin:10px 0 6px;">Core Responsibilities</div><ul style="margin:0 0 12px;padding-left:18px;font-size:13px;color:#334155;">${respItems}</ul>` : ''}
      ${toolBadges ? `<div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:#0891b2;margin:10px 0 6px;">Tools &amp; Technologies</div><div>${toolBadges}</div>` : ''}
    </div>

    <div style="margin:0 0 18px;padding:12px 15px;background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;font-size:12.5px;color:#92400e;">
      <strong>Reminder:</strong> ${esc(settings.unpaidNotice)}
    </div>

    <p style="margin:0 0 12px;font-size:13.5px;color:#475569;">
      Our recruitment team will carefully review your application. Shortlisted candidates may be contacted for the next stage of the selection process.
    </p>
    <p style="margin:18px 0 0;color:#0b1f3a;">
      Stay connected with <strong>${esc(settings.companyName)}</strong>.<br />
      <em>${esc(settings.tagline)}</em>
    </p>
  `;

  const reqText = (roleSpec?.requirements || []).map((r) => `  - ${r}`).join('\n');
  return {
    subject: `Application Received (${application.refId}) — ${application.positionTitle} | M-Square Devs`,
    html: buildEmailWrapper({
      preheader: `Hi ${applicantName}, we received your application (${application.refId}) for ${application.positionTitle}.`,
      title: 'Application Received!',
      bodyHtml,
      settings,
    }),
    text: `Hi ${applicantName},\n\nThank you for applying to ${settings.companyName} ${settings.recruitmentTitle}!\n\nReference ID: ${application.refId}\nPosition: ${application.positionTitle}\nAcademic System: ${application.academicSystemLabel || '—'}\nStudy Year / Semester: ${application.studyYear || '—'} / ${application.semester || '—'}\nProgram: ${settings.recruitmentType} | ${settings.internshipType} | ${settings.internshipDuration} | ${settings.weeklyCommitment}\n\nKey Requirements:\n${reqText}\n\nOur team will review your information and contact shortlisted candidates.\n\nOfficial Contact: ${settings.officialEmail}\nSupport: ${settings.supportEmail}`,
  };
}

async function sendMail({ to, subject, html, text, category = 'general', recipientName = '' }) {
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
    : smtp.fromEmail || settings.officialEmail || 'm2devs.official@gmail.com';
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
    await transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to,
      subject,
      html,
      text,
    });
  } catch (err) {
    status = 'failed_smtp';
    error = err.message || String(err);
    console.error(`[MAIL] SMTP failed for ${to}: ${error}`);
  }

  // Keep a bounded delivery history for the Admin audit view.
  const record = {
    id: entryId,
    to,
    recipientName,
    subject,
    category,
    status,
    error,
    sentAt,
    html,
  };
  const outbox = getCollection('outbox');
  await outbox.insertOne({ ...record, _id: entryId });
  const expiredEntries = await outbox.find({}, { projection: { _id: 1 } })
    .sort({ sentAt: -1 })
    .skip(200)
    .toArray();
  if (expiredEntries.length) {
    await outbox.deleteMany({ _id: { $in: expiredEntries.map((entry) => entry._id) } });
  }

  return { status, error, outboxId: entryId, mode: 'smtp' };
}

module.exports = {
  isSmtpConfigured,
  buildOtpEmail,
  buildApplicationReceivedEmail,
  sendMail,
};
