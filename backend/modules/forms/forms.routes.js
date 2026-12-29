'use strict';

const express = require('express');
const crypto = require('crypto');
const { getCollection, computeEffectiveRoleState } = require('../../lib/db');
const { requireAdmin } = require('../../lib/auth');
const { z, formFieldSchema } = require('../../lib/validators');
const { CACHE_PREFIX, configuredTtl, invalidateCacheByPattern, remember } = require('../../lib/cache');
const { logAudit } = require('../audit/audit.service');

const router = express.Router();

/**
 * Public: returns the active immutable form schema for a specific recruitment role.
 */
router.get('/roles/:roleId', async (req, res) => {
  const roleId = String(req.params.roleId || '').trim();
  const role = await getCollection('roles').findOne({ id: roleId }, { projection: { _id: 0 } });
  if (!role) return res.status(404).json({ error: 'Role not found.' });
  const { effectiveStatus } = computeEffectiveRoleState(role);
  if (req.user?.role !== 'admin' && ['draft', 'archived'].includes(effectiveStatus)) {
    return res.status(404).json({ error: 'Role not found.' });
  }

  const versionNum = role.activeFormVersion || 1;
  const cacheKey = `${CACHE_PREFIX}public-form:${crypto.createHash('sha256').update(`${roleId}:${versionNum}`).digest('hex')}`;
  const loadForm = async () => {
    const form = await getCollection('formVersions').findOne(
      { roleId, version: versionNum },
      { projection: { _id: 0 } }
    );
    return {
      roleId,
      version: form ? form.version : 1,
      formId: form ? form.id : `${roleId}_v1`,
      fields: form ? [...(form.fields || [])].sort((a, b) => (a.order || 0) - (b.order || 0)) : [],
    };
  };
  const response = req.user?.role === 'admin'
    ? await loadForm()
    : await remember(cacheKey, configuredTtl('CACHE_TTL_PUBLIC_FORM_SEC', 300), loadForm);
  res.json(response);
});

/**
 * Admin: list all immutable form versions for a role.
 */
router.get('/admin/:roleId/versions', requireAdmin, async (req, res) => {
  const roleId = String(req.params.roleId || '').trim();
  const versions = await getCollection('formVersions')
    .find({ roleId }, { projection: { _id: 0 } })
    .sort({ version: -1 })
    .toArray();
  res.json({ roleId, versions });
});

const publishFormSchema = z.object({
  fields: z.array(formFieldSchema).min(1, 'A form must contain at least one question.').max(100),
  note: z.string().trim().max(300).optional().default(''),
});

/**
 * Admin: publishes an immutable new form version (vN+1) without modifying previous versions.
 * Existing applications preserve their exact original `formVersion` & `formSnapshot`.
 */
router.post('/admin/:roleId/publish', requireAdmin, async (req, res) => {
  const roleId = String(req.params.roleId || '').trim();
  const role = await getCollection('roles').findOne({ id: roleId });
  if (!role) return res.status(404).json({ error: 'Role not found.' });

  const parsed = publishFormSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid form schema.' });
  }

  // Ensure field IDs are unique within the form version
  const ids = new Set();
  for (const field of parsed.data.fields) {
    if (ids.has(field.id)) {
      return res.status(400).json({ error: `Duplicate question ID "${field.id}". Each question needs a unique ID.` });
    }
    ids.add(field.id);
    if (field.showIf?.fieldId && !ids.has(field.showIf.fieldId)) {
      // Allow forward lookup only if target exists anywhere in form
      const exists = parsed.data.fields.some((other) => other.id === field.showIf.fieldId && other.id !== field.id);
      if (!exists) {
        return res.status(400).json({ error: `Conditional rule on "${field.label}" references missing field "${field.showIf.fieldId}".` });
      }
    }
  }

  const normalizedFields = parsed.data.fields.map((f, idx) => ({ ...f, order: idx + 1 }));

  const formVersions = getCollection('formVersions');
  const latest = await formVersions.findOne({ roleId }, { sort: { version: -1 } });
  const nextVersion = (latest?.version || 0) + 1;
  const id = `${roleId}_v${nextVersion}`;

  const doc = {
    _id: id,
    id,
    roleId,
    version: nextVersion,
    published: true,
    immutable: true,
    note: parsed.data.note,
    fields: normalizedFields,
    createdBy: req.user.id,
    createdByName: req.user.name,
    createdAt: new Date().toISOString(),
  };

  await formVersions.insertOne(doc);
  await getCollection('roles').updateOne({ id: roleId }, { $set: { activeFormVersion: nextVersion } });
  await Promise.all([
    invalidateCacheByPattern(`${CACHE_PREFIX}public-form:*`),
    invalidateCacheByPattern(`${CACHE_PREFIX}public-config:*`),
  ]);
  await logAudit({
    action: 'form.version_published',
    targetType: 'formVersion',
    targetId: id,
    metadata: { roleId, version: nextVersion, fieldCount: normalizedFields.length },
    req,
  });

  const { _id, ...safeDoc } = doc;
  res.status(201).json({ formVersion: safeDoc, message: `Published immutable form version v${nextVersion} for ${role.title}.` });
});

module.exports = router;
