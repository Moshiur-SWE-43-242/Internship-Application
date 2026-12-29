'use strict';

const { z } = require('zod');

const COMMON_WEAK_PASSWORDS = new Set([
  'password', 'password123', '12345678', '123456789', '1234567890',
  'qwerty123', 'admin123', 'admin@123', 'welcome123', 'letmein123',
  'changeme', 'changeme@2026', 'msquare123', 'iloveyou', 'abc123456',
]);

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(email));
}

function isValidHttpUrl(val) {
  const str = String(val || '').trim();
  if (!str) return false;
  try {
    const u = new URL(str);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function validateStrongPassword(password) {
  const pwd = String(password || '');
  if (pwd.length < 10) return 'Password must be at least 10 characters long.';
  if (pwd.length > 128) return 'Password must be 128 characters or fewer.';
  if (!/[a-z]/.test(pwd)) return 'Password must include at least one lowercase letter.';
  if (!/[A-Z]/.test(pwd)) return 'Password must include at least one uppercase letter.';
  if (!/[0-9]/.test(pwd)) return 'Password must include at least one number.';
  if (!/[^A-Za-z0-9]/.test(pwd)) return 'Password must include at least one special character (e.g., !@#$%^&*).';
  if (COMMON_WEAK_PASSWORDS.has(pwd.toLowerCase())) return 'This password is too common. Please choose a stronger password.';
  return null;
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasUnsafeMongoKey(obj, depth = 0) {
  if (depth > 8 || obj === null || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) return obj.some((item) => hasUnsafeMongoKey(item, depth + 1));
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (hasUnsafeMongoKey(obj[key], depth + 1)) return true;
  }
  return false;
}

function stripUnsafeText(value, maxLen = 5000) {
  return String(value ?? '').replace(/\0/g, '').trim().slice(0, maxLen);
}

const optionalUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => !v || isValidHttpUrl(v), { message: 'URL must start with https:// or http://' })
  .optional()
  .default('');

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine(isValidEmail, { message: 'Please enter a valid email address.' });

const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Phone number is too short.')
  .max(25, 'Phone number is too long.')
  .regex(/^[+0-9()\s-]+$/, 'Phone number contains invalid characters.');

const APPLICATION_STATUSES = ['New', 'Shortlisted', 'Interview', 'Selected', 'Rejected'];
const CAMPAIGN_STATUSES = ['draft', 'scheduled', 'published', 'closed', 'archived'];
const FORM_FIELD_TYPES = [
  'short_text',
  'long_text',
  'email',
  'phone',
  'number',
  'dropdown',
  'radio',
  'checkbox',
  'date',
  'url',
  'file',
  'scale', // preserved for legacy v1 1–5 skill rating compatibility
];

const formFieldSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  type: z.enum(FORM_FIELD_TYPES),
  label: z.string().trim().min(1).max(300),
  description: z.string().trim().max(500).optional().default(''),
  placeholder: z.string().trim().max(200).optional().default(''),
  required: z.boolean().optional().default(false),
  allowOther: z.boolean().optional().default(false),
  options: z.array(z.string().trim().min(1).max(160)).max(50).optional().default([]),
  fullWidth: z.boolean().optional().default(true),
  order: z.number().int().min(0).max(500).optional().default(0),
  validation: z.object({
    minLength: z.number().int().min(0).max(10000).optional(),
    maxLength: z.number().int().min(1).max(20000).optional(),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    pattern: z.string().max(200).optional(),
    patternMessage: z.string().max(200).optional(),
  }).optional().default({}),
  showIf: z.object({
    fieldId: z.string().trim().min(1).max(64),
    operator: z.enum(['equals', 'not_equals', 'contains', 'not_empty']),
    value: z.union([z.string().max(200), z.number(), z.boolean()]).optional().default(''),
  }).nullable().optional().default(null),
});

function evaluateCondition(showIf, answersById) {
  if (!showIf || !showIf.fieldId) return true;
  const raw = answersById ? answersById[showIf.fieldId] : undefined;
  const valStr = Array.isArray(raw) ? raw.join(', ') : String(raw ?? '').trim();
  const target = String(showIf.value ?? '').trim();

  switch (showIf.operator) {
    case 'equals':
      return valStr.toLowerCase() === target.toLowerCase();
    case 'not_equals':
      return valStr.toLowerCase() !== target.toLowerCase();
    case 'contains':
      if (Array.isArray(raw)) return raw.some((item) => String(item).toLowerCase() === target.toLowerCase());
      return valStr.toLowerCase().includes(target.toLowerCase());
    case 'not_empty':
      return Array.isArray(raw) ? raw.length > 0 : valStr.length > 0;
    default:
      return true;
  }
}

/**
 * Validates answers submitted against a specific immutable form version.
 * Returns { ok, sanitizedAnswersById, displayAnswers, errors }.
 */
function validateDynamicAnswers(formFields, rawAnswersById = {}, uploadedFieldIds = new Set()) {
  const answersById = {};
  const displayAnswers = {};
  const errors = {};
  const sorted = [...(formFields || [])].sort((a, b) => (a.order || 0) - (b.order || 0));

  for (const f of sorted) {
    const visible = evaluateCondition(f.showIf, answersById);
    if (!visible) continue;

    if (f.type === 'file') {
      const hasFile = uploadedFieldIds.has(f.id);
      if (f.required && !hasFile) errors[f.id] = `${f.label} requires a PDF upload.`;
      answersById[f.id] = hasFile ? '[PDF Uploaded]' : '';
      continue;
    }

    const raw = rawAnswersById[f.id];
    const v = f.validation || {};

    if (f.type === 'checkbox') {
      const arr = Array.isArray(raw) ? raw.map((x) => stripUnsafeText(x, 200)).filter(Boolean) : [];
      if (f.required && arr.length === 0) {
        errors[f.id] = `Please select at least one option for "${f.label}".`;
      }
      answersById[f.id] = arr;
      displayAnswers[f.label] = arr.join(', ');
      continue;
    }

    const str = stripUnsafeText(raw, f.type === 'long_text' ? 10000 : 2000);
    if (f.required && !str) {
      errors[f.id] = `"${f.label}" is required.`;
      answersById[f.id] = '';
      displayAnswers[f.label] = '';
      continue;
    }
    if (!str) {
      answersById[f.id] = '';
      displayAnswers[f.label] = '';
      continue;
    }

    if (f.type === 'email' && !isValidEmail(str)) errors[f.id] = `Enter a valid email for "${f.label}".`;
    if (f.type === 'url' && !isValidHttpUrl(str)) errors[f.id] = `Enter a valid https:// or http:// URL for "${f.label}".`;
    if (f.type === 'phone' && !/^[+0-9()\s-]{7,25}$/.test(str)) errors[f.id] = `Enter a valid phone number for "${f.label}".`;
    if (f.type === 'number' || f.type === 'scale') {
      const n = Number(str);
      if (!Number.isFinite(n)) {
        errors[f.id] = `"${f.label}" must be a valid number.`;
      } else {
        if (f.type === 'scale' && (n < 1 || n > 5)) errors[f.id] = `"${f.label}" must be between 1 and 5.`;
        if (v.min !== undefined && n < v.min) errors[f.id] = `"${f.label}" must be at least ${v.min}.`;
        if (v.max !== undefined && n > v.max) errors[f.id] = `"${f.label}" must be at most ${v.max}.`;
      }
    }
    if (v.minLength && str.length < v.minLength) errors[f.id] = `"${f.label}" must be at least ${v.minLength} characters.`;
    if (v.maxLength && str.length > v.maxLength) errors[f.id] = `"${f.label}" must be ${v.maxLength} characters or fewer.`;
    if (v.pattern) {
      try {
        const re = new RegExp(v.pattern);
        if (!re.test(str)) errors[f.id] = v.patternMessage || `"${f.label}" format is invalid.`;
      } catch {
        // Ignore invalid admin regex defensively
      }
    }

    answersById[f.id] = str;
    displayAnswers[f.label] = str;
  }

  return {
    ok: Object.keys(errors).length === 0,
    answersById,
    displayAnswers,
    errors,
  };
}

module.exports = {
  z,
  normalizeEmail,
  isValidEmail,
  isValidHttpUrl,
  validateStrongPassword,
  escapeRegex,
  hasUnsafeMongoKey,
  stripUnsafeText,
  optionalUrlSchema,
  emailSchema,
  phoneSchema,
  APPLICATION_STATUSES,
  CAMPAIGN_STATUSES,
  FORM_FIELD_TYPES,
  formFieldSchema,
  evaluateCondition,
  validateDynamicAnswers,
};
