/**
 * M-Square Devs — Internship Recruitment 2026 Full-Stack Portal (Hardened v2.1)
 * Preserves existing corporate branding, logo, official banner, and leadership messages.
 * Adds: CSRF headers, safeUrl XSS protection, strong passwords, Forgot Password,
 * MFA (TOTP), Dynamic Form Builder with conditional questions, HR assignments,
 * pagination, private notes, interview scheduling, audit logs & session management.
 */
(() => {
  'use strict';

  const DRAFT_KEY = 'msd_v2_draft';
  const MAX_PDF_MB = 10;
  const MAX_APPLICANT_PHOTO_MB = 5;

  const ROLE_ICONS = {
    frontend: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
    backend: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>`,
    fullstack: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
    uiux: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg>`,
    graphic: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19 7-7 3 3-7 7-3-3Z"/><path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5Z"/><path d="m2 2 7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>`,
  };

  const DECLARATIONS = [
    'I understand that this is an UNPAID internship and no salary or stipend will be provided.',
    'I confirm that all information provided is accurate.',
    'I understand the proposed internship duration and weekly commitment.',
    'I agree to maintain professional conduct and confidentiality.',
    'I understand that submitting this application does not guarantee selection or employment.',
  ];

  const FIELD_TYPE_LABELS = {
    short_text: 'Short Text',
    long_text: 'Long Text',
    email: 'Email',
    phone: 'Phone',
    number: 'Number',
    dropdown: 'Dropdown',
    radio: 'Radio',
    checkbox: 'Checkbox',
    date: 'Date',
    url: 'URL',
    file: 'File Upload (PDF)',
    scale: 'Rating Scale (1–5)',
  };

  function getAvailabilityQuestions() {
    const dur = state.settings.internshipDuration || '16 weeks';
    return [
      { id: 'av_hours', type: 'radio', label: 'How many hours can you commit weekly?', options: ['3–5 hours', '6–8 hours', '9–12 hours', '12+ hours'], required: true, fullWidth: true },
      { id: 'av_meetings', type: 'radio', label: 'Are you available for regular online team meetings?', options: ['Yes', 'No'], required: true, fullWidth: false },
      { id: 'av_duration', type: 'radio', label: `Can you commit to the proposed ${dur} internship?`, options: ['Yes', 'No'], required: true, fullWidth: false },
      { id: 'av_remote', type: 'radio', label: 'Are you comfortable working remotely?', options: ['Yes', 'No'], required: true, fullWidth: false },
      { id: 'av_start', type: 'date', label: 'Earliest available start date', required: false, fullWidth: false },
      { id: 'av_sched', type: 'checkbox', label: 'What is your preferred working schedule?', options: ['Weekday mornings', 'Weekday afternoons', 'Weekday evenings', 'Weekends', 'Flexible schedule'], allowOther: true, required: true, fullWidth: true },
      { id: 'av_why', type: 'long_text', label: 'Why do you want to join M-Square Devs?', required: true, fullWidth: true },
      { id: 'av_skills', type: 'long_text', label: 'What skills do you want to develop?', required: true, fullWidth: true },
      { id: 'av_dead', type: 'long_text', label: 'How do you handle deadlines and teamwork?', required: true, fullWidth: true },
      { id: 'av_unknown', type: 'long_text', label: 'What would you do if assigned a task you do not know how to complete?', required: true, fullWidth: true },
    ];
  }

  function getSemesterOptions(system, studyYear) {
    const isTri = system === 'tri';
    const maxSem = isTri ? 12 : 8;
    const perYear = isTri ? 3 : 2;
    const yearMap = { '1st Year': 1, '2nd Year': 2, '3rd Year': 3, '4th Year': 4 };
    const yr = yearMap[studyYear];
    const list = [];
    for (let s = 1; s <= maxSem; s++) {
      const y = Math.ceil(s / perYear);
      if (yr && y !== yr) continue;
      list.push(`Semester ${s} (Year ${y})`);
    }
    return list;
  }

  function inferYearFromSemester(system, semesterLabel) {
    const m = String(semesterLabel || '').match(/Semester\s+(\d+)/i);
    if (!m) return '';
    const sem = Number(m[1]);
    const y = Math.ceil(sem / (system === 'tri' ? 3 : 2));
    return `${y}${y === 1 ? 'st' : y === 2 ? 'nd' : y === 3 ? 'rd' : 'th'} Year`;
  }

  // ---------------------------------------------------------------------------
  // Global State
  // ---------------------------------------------------------------------------
  const state = {
    view: 'apply',
    settings: {},
    roles: [],
    emailConfigured: false,
    csrfToken: '',
    user: null,
    mfaVerified: true,
    mfaRequiredForPrivileged: false,
    // Auth UI
    authTab: 'login', // login | register | verify | forgot | reset | mfa
    resetEmail: '',
    // Dynamic Form State
    activeFormCache: {}, // roleId -> { version, formId, fields }
    step: 0,
    maxReached: 0,
    roleId: '',
    academicSystem: 'dual',
    values: {},
    otherTexts: {},
    extraFiles: {}, // fieldId -> File
    declarations: DECLARATIONS.map(() => false),
    comments: '',
    cvFile: null,
    applicantPhoto: null,
    submittedReceipt: null,
    // HR Dashboard
    hrFilters: { search: '', role: '', status: '', academicSystem: '', minScore: '', maxScore: '', page: 1 },
    // Admin Panel
    adminTab: 'overview',
    adminRoles: [],
    aboutTab: 'leadership',
    selectedAdminRoleId: 'frontend',
    builderRoleId: 'frontend',
    builderDraftFields: null,
    builderVersions: [],
    auditPage: 1,
    mfaSetupData: null,
  };

  let lastFocusedBeforeModal = null;
  let modalReturn = null;
  let cookiePreferencesOpener = null;
  let cookieConsent = null;
  const COOKIE_CONSENT_VERSION = 1;

  // ---------------------------------------------------------------------------
  // Safety & DOM Utilities
  // ---------------------------------------------------------------------------
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  /**
   * Neutralizes javascript:, data:, vbscript: and other unsafe URL schemes.
   */
  function safeUrl(raw, allowMailto = false) {
    const str = String(raw || '').trim();
    if (!str) return '';
    try {
      const u = new URL(str, window.location.origin);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
      if (allowMailto && u.protocol === 'mailto:') return u.href;
      return '';
    } catch {
      return '';
    }
  }

  function safeHrefAttr(raw, allowMailto = false) {
    const cleaned = safeUrl(raw, allowMailto);
    return cleaned ? esc(cleaned) : '#';
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function evaluateCondition(showIf, values) {
    if (!showIf || !showIf.fieldId) return true;
    const raw = values[showIf.fieldId];
    const valStr = Array.isArray(raw) ? raw.join(', ') : String(raw ?? '').trim();
    const target = String(showIf.value ?? '').trim();
    switch (showIf.operator) {
      case 'equals': return valStr.toLowerCase() === target.toLowerCase();
      case 'not_equals': return valStr.toLowerCase() !== target.toLowerCase();
      case 'contains':
        if (Array.isArray(raw)) return raw.some((x) => String(x).toLowerCase() === target.toLowerCase());
        return valStr.toLowerCase().includes(target.toLowerCase());
      case 'not_empty': return Array.isArray(raw) ? raw.length > 0 : valStr.length > 0;
      default: return true;
    }
  }

  function showToast(msg, ms = 3200) {
    const el = document.getElementById('toast');
    el.textContent = String(msg || '');
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), ms);
  }

  function readCookieConsent() {
    try {
      const saved = JSON.parse(localStorage.getItem('msd_cookie_preferences') || 'null');
      if (!saved || saved.version !== COOKIE_CONSENT_VERSION || typeof saved.analytics !== 'boolean' || typeof saved.marketing !== 'boolean') return null;
      return saved;
    } catch {
      return null;
    }
  }

  function updateCookieConsentUI() {
    const banner = document.getElementById('cookie-consent-banner');
    const backdrop = document.getElementById('cookie-preferences-backdrop');
    if (banner) banner.hidden = Boolean(cookieConsent) || !backdrop.hidden;
  }

  function closeCookiePreferences() {
    const backdrop = document.getElementById('cookie-preferences-backdrop');
    if (!backdrop || backdrop.hidden) return;
    backdrop.hidden = true;
    updateCookieConsentUI();
    (cookiePreferencesOpener || document.getElementById('cookie-settings-trigger'))?.focus();
  }

  function openCookiePreferences() {
    const backdrop = document.getElementById('cookie-preferences-backdrop');
    if (!backdrop) return;
    cookiePreferencesOpener = document.activeElement;
    document.getElementById('cookie-analytics').checked = Boolean(cookieConsent && cookieConsent.analytics);
    document.getElementById('cookie-marketing').checked = Boolean(cookieConsent && cookieConsent.marketing);
    backdrop.hidden = false;
    document.getElementById('cookie-preferences-close').focus();
    updateCookieConsentUI();
  }

  function saveCookieConsent(analytics, marketing) {
    const next = {
      version: COOKIE_CONSENT_VERSION,
      updatedAt: new Date().toISOString(),
      essential: true,
      analytics: Boolean(analytics),
      marketing: Boolean(marketing),
    };
    try {
      localStorage.setItem('msd_cookie_preferences', JSON.stringify(next));
      cookieConsent = next;
      document.getElementById('cookie-preferences-backdrop').hidden = true;
      updateCookieConsentUI();
      (cookiePreferencesOpener || document.getElementById('cookie-settings-trigger'))?.focus();
      return true;
    } catch {
      if (next.analytics || next.marketing) {
        showToast('Could not save your preferences. Optional categories remain disabled.');
        return false;
      }
      cookieConsent = next;
      document.getElementById('cookie-preferences-backdrop').hidden = true;
      updateCookieConsentUI();
      (cookiePreferencesOpener || document.getElementById('cookie-settings-trigger'))?.focus();
      showToast('Non-essential categories are disabled for this visit; your choice could not be saved.');
      return false;
    }
  }

  function initializeCookieConsent() {
    cookieConsent = readCookieConsent();
    updateCookieConsentUI();

    document.getElementById('cookie-settings-trigger').addEventListener('click', openCookiePreferences);
    document.getElementById('cookie-customize').addEventListener('click', openCookiePreferences);
    document.getElementById('cookie-accept').addEventListener('click', () => saveCookieConsent(true, true));
    document.getElementById('cookie-reject').addEventListener('click', () => saveCookieConsent(false, false));
    document.getElementById('cookie-preferences-reject').addEventListener('click', () => saveCookieConsent(false, false));
    document.getElementById('cookie-preferences-save').addEventListener('click', () => {
      saveCookieConsent(document.getElementById('cookie-analytics').checked, document.getElementById('cookie-marketing').checked);
    });
    document.getElementById('cookie-preferences-cancel').addEventListener('click', closeCookiePreferences);
    document.getElementById('cookie-preferences-close').addEventListener('click', closeCookiePreferences);
    document.getElementById('cookie-preferences-backdrop').addEventListener('click', (event) => {
      if (event.target.id === 'cookie-preferences-backdrop') closeCookiePreferences();
    });
    document.addEventListener('keydown', (event) => {
      const backdrop = document.getElementById('cookie-preferences-backdrop');
      if (backdrop.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeCookiePreferences();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(backdrop.querySelectorAll('button:not([disabled]), input:not([disabled])'));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  async function api(url, opts = {}) {
    const method = (opts.method || 'GET').toUpperCase();
    const isFormData = opts.body instanceof FormData;
    const headers = { ...(opts.headers || {}) };
    if (!isFormData && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && state.csrfToken) {
      headers['X-CSRF-Token'] = state.csrfToken;
    }

    const res = await fetch(url, {
      credentials: 'same-origin',
      ...opts,
      method,
      headers,
      body: isFormData || typeof opts.body === 'string' || !opts.body ? opts.body : JSON.stringify(opts.body),
    });

    const data = await res.json().catch(() => ({}));

    if (res.status === 401 && !url.includes('/api/auth/login') && !url.includes('/api/auth/change-password')) {
      if (state.user) {
        state.user = null;
        showToast('Your session expired. Please sign in again.');
        state.authTab = 'login';
        navigate('auth');
      }
    }
    if (res.status === 403 && data.mfaRequired) {
      state.mfaVerified = false;
      if (data.mfaSetupRequired) state.mfaRequiredForPrivileged = true;
      state.authTab = 'mfa';
      navigate('auth');
      throw new Error(data.error || 'MFA verification required.');
    }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function saveDraft() {
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          step: state.step,
          maxReached: state.maxReached,
          roleId: state.roleId,
          academicSystem: state.academicSystem,
          values: state.values,
          otherTexts: state.otherTexts,
          declarations: state.declarations,
          comments: state.comments,
        })
      );
    } catch {}
  }

  function loadDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d) return;
      state.roleId = d.roleId || '';
      state.academicSystem = d.academicSystem === 'tri' ? 'tri' : 'dual';
      state.values = d.values || {};
      state.otherTexts = d.otherTexts || {};
      state.declarations = Array.isArray(d.declarations) && d.declarations.length === 5 ? d.declarations : DECLARATIONS.map(() => false);
      state.comments = d.comments || '';
      state.maxReached = Math.min(Number(d.maxReached) || 0, 4);
      state.step = Math.min(Number(d.step) || 0, 4);
      if (state.step >= 2 && !state.roleId) state.step = 1;
    } catch {}
  }

  function resetDraft() {
    localStorage.removeItem(DRAFT_KEY);
    state.step = 0;
    state.maxReached = 0;
    state.roleId = '';
    state.academicSystem = 'dual';
    state.values = {};
    state.otherTexts = {};
    state.extraFiles = {};
    state.declarations = DECLARATIONS.map(() => false);
    state.comments = '';
    state.cvFile = null;
    state.submittedReceipt = null;
    prefillFromUser();
  }

  function prefillFromUser() {
    if (!state.user) return;
    if (!state.values.fullName) state.values.fullName = state.user.name;
    if (!state.values.email) state.values.email = state.user.email;
  }

  async function ensureRoleFormLoaded(roleId) {
    if (!roleId) return [];
    if (state.activeFormCache[roleId]) return state.activeFormCache[roleId].fields;
    const data = await api(`/api/forms/roles/${encodeURIComponent(roleId)}`);
    state.activeFormCache[roleId] = data;
    return data.fields || [];
  }

  // Modal helpers with focus restoration
  function openModal(title, sub, bodyHtml) {
    lastFocusedBeforeModal = document.activeElement;
    document.getElementById('app-modal-title').textContent = String(title || 'Details');
    document.getElementById('app-modal-sub').textContent = String(sub || '');
    document.getElementById('app-modal-body').innerHTML = bodyHtml;
    const modal = document.getElementById('app-modal');
    modal.classList.add('open');
    document.getElementById('app-modal-close')?.focus();
  }

  function closeModal() {
    if (modalReturn) {
      const restore = modalReturn;
      modalReturn = null;
      restore();
      return;
    }
    document.getElementById('app-modal').classList.remove('open');
    if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
      lastFocusedBeforeModal.focus();
      lastFocusedBeforeModal = null;
    }
  }

  function openImageCropEditor(file, { title, aspectRatio = 1, circular = false, onApply }) {
    const image = new Image();
    const imageUrl = URL.createObjectURL(file);
    image.onload = () => {
      const modal = document.getElementById('app-modal');
      const modalBody = document.getElementById('app-modal-body');
      const nested = modal.classList.contains('open');
      let savedBody = null;
      let savedTitle = '';
      let savedSub = '';
      let savedFocus = lastFocusedBeforeModal;
      if (nested) {
        savedBody = document.createDocumentFragment();
        while (modalBody.firstChild) savedBody.appendChild(modalBody.firstChild);
        savedTitle = document.getElementById('app-modal-title').textContent;
        savedSub = document.getElementById('app-modal-sub').textContent;
        modalReturn = () => {
          modalBody.replaceChildren(savedBody);
          document.getElementById('app-modal-title').textContent = savedTitle;
          document.getElementById('app-modal-sub').textContent = savedSub;
          lastFocusedBeforeModal = savedFocus;
          modal.classList.add('open');
          document.getElementById('app-modal-close')?.focus();
        };
      }
      openModal(`Crop ${String(title || 'image').toLowerCase()}`, 'Drag to reposition. Use the slider to zoom.', `
        <div class="brand-crop-editor">
          <div class="brand-crop-stage ${circular ? 'brand-crop-stage-circle' : ''}" data-crop-stage style="aspect-ratio:${aspectRatio};">
            <img data-crop-image alt="Image crop preview" draggable="false" />
            <span class="brand-crop-guide" aria-hidden="true"></span>
          </div>
          <label class="brand-crop-zoom-label" for="brand-crop-zoom"><span>Zoom</span><output data-crop-zoom-value>100%</output></label>
          <input id="brand-crop-zoom" class="brand-crop-zoom" data-crop-zoom type="range" min="1" max="3" step="0.01" value="1" />
          <p class="brand-crop-help">The crop preview matches how this image appears on the site.</p>
          <div class="brand-crop-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-crop-reset>Reset crop</button>
            <div><button type="button" class="btn btn-secondary btn-sm" data-crop-cancel>Cancel</button><button type="button" class="btn btn-primary btn-sm" data-crop-save>Apply crop &amp; save</button></div>
          </div>
        </div>`);
      const stage = document.querySelector('[data-crop-stage]');
      const preview = document.querySelector('[data-crop-image]');
      const zoomInput = document.querySelector('[data-crop-zoom]');
      const zoomValue = document.querySelector('[data-crop-zoom-value]');
      const saveButton = document.querySelector('[data-crop-save]');
      const baseScale = () => circular
        ? Math.min(stage.clientWidth / image.naturalWidth, stage.clientHeight / image.naturalHeight)
        : Math.max(stage.clientWidth / image.naturalWidth, stage.clientHeight / image.naturalHeight);
      let zoom = 1;
      let offsetX = 0;
      let offsetY = 0;
      let drag = null;
      const renderCrop = (center = false) => {
        const stageWidth = stage.clientWidth;
        const stageHeight = stage.clientHeight;
        const scale = baseScale() * zoom;
        const imageWidth = image.naturalWidth * scale;
        const imageHeight = image.naturalHeight * scale;
        if (center) {
          offsetX = (stageWidth - imageWidth) / 2;
          offsetY = (stageHeight - imageHeight) / 2;
        }
        const minX = Math.min(0, stageWidth - imageWidth);
        const maxX = Math.max(0, stageWidth - imageWidth);
        const minY = Math.min(0, stageHeight - imageHeight);
        const maxY = Math.max(0, stageHeight - imageHeight);
        offsetX = Math.min(maxX, Math.max(minX, offsetX));
        offsetY = Math.min(maxY, Math.max(minY, offsetY));
        preview.style.width = `${imageWidth}px`;
        preview.style.height = `${imageHeight}px`;
        preview.style.left = `${offsetX}px`;
        preview.style.top = `${offsetY}px`;
        zoomValue.value = `${Math.round(zoom * 100)}%`;
        zoomValue.textContent = zoomValue.value;
      };
      preview.addEventListener('load', () => {
        URL.revokeObjectURL(imageUrl);
        renderCrop(true);
      }, { once: true });
      preview.src = imageUrl;
      stage.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        drag = { x: event.clientX, y: event.clientY, offsetX, offsetY };
        stage.setPointerCapture(event.pointerId);
        stage.classList.add('is-dragging');
      });
      stage.addEventListener('pointermove', (event) => {
        if (!drag) return;
        offsetX = drag.offsetX + event.clientX - drag.x;
        offsetY = drag.offsetY + event.clientY - drag.y;
        renderCrop();
      });
      const endDrag = () => {
        drag = null;
        stage.classList.remove('is-dragging');
      };
      stage.addEventListener('pointerup', endDrag);
      stage.addEventListener('pointercancel', endDrag);
      zoomInput.addEventListener('input', () => {
        const centerX = stage.clientWidth / 2;
        const centerY = stage.clientHeight / 2;
        const oldScale = baseScale() * zoom;
        const sourceX = (centerX - offsetX) / oldScale;
        const sourceY = (centerY - offsetY) / oldScale;
        zoom = Number(zoomInput.value);
        const newScale = baseScale() * zoom;
        offsetX = centerX - sourceX * newScale;
        offsetY = centerY - sourceY * newScale;
        renderCrop();
      });
      document.querySelector('[data-crop-reset]').addEventListener('click', () => {
        zoom = 1;
        zoomInput.value = '1';
        renderCrop(true);
      });
      document.querySelector('[data-crop-cancel]').addEventListener('click', closeModal);
      saveButton.addEventListener('click', async () => {
        saveButton.disabled = true;
        saveButton.textContent = 'Preparing image...';
        try {
          const scale = baseScale() * zoom;
          const sourceWidth = stage.clientWidth / scale;
          const sourceHeight = stage.clientHeight / scale;
          const outputScale = Math.min(1600 / Math.max(sourceWidth, sourceHeight), 1);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(sourceWidth * outputScale));
          canvas.height = Math.max(1, Math.round(sourceHeight * outputScale));
          const context = canvas.getContext('2d');
          if (!context) throw new Error('Image editing is unavailable in this browser.');
          if (circular) {
            context.fillStyle = '#fff';
            context.fillRect(0, 0, canvas.width, canvas.height);
          }
          context.drawImage(
            image,
            (offsetX / scale) * outputScale,
            (offsetY / scale) * outputScale,
            image.naturalWidth * outputScale,
            image.naturalHeight * outputScale
          );
          const mimeType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          const blob = await new Promise((resolve, reject) => canvas.toBlob((result) => {
            if (result) resolve(result);
            else reject(new Error('The cropped image could not be created.'));
          }, mimeType, 0.9));
          if (blob.size > 5 * 1024 * 1024) throw new Error('The cropped image is over 5 MB. Zoom or crop tighter and try again.');
          const extension = mimeType === 'image/png' ? 'png' : 'jpg';
          await onApply(new File([blob], `cropped-image.${extension}`, { type: mimeType }));
          closeModal();
        } catch (err) {
          showToast(err.message);
          saveButton.disabled = false;
          saveButton.textContent = 'Apply crop & save';
        }
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(imageUrl);
      showToast('This image could not be opened. Please choose a valid JPEG or PNG.');
    };
    image.src = imageUrl;
  }

  // ---------------------------------------------------------------------------
  // Shell & Navigation
  // ---------------------------------------------------------------------------
  function syncShell() {
    const s = state.settings;
    const ann = document.getElementById('announcement-bar');
    if (s.announcementBanner) {
      ann.textContent = s.announcementBanner;
      ann.hidden = false;
    } else {
      ann.hidden = true;
    }

    document.getElementById('footer-company-name').textContent = s.companyName || 'M-Square Devs';
    document.getElementById('footer-copy-company').textContent = s.companyName || 'M-Square Devs';
    document.getElementById('footer-tagline').textContent = s.tagline || '';
    const sup = document.getElementById('footer-support-email');
    sup.href = safeHrefAttr(`mailto:${s.supportEmail || 'm2devs.support@gmail.com'}`, true);
    sup.textContent = s.supportEmail || 'm2devs.support@gmail.com';
    document.getElementById('footer-mode-note').textContent = `${s.recruitmentType || 'Remote'} • UNPAID • ${s.internshipDuration || '16 weeks'} • ${s.weeklyCommitment || '6–8 hrs/week'}`;

    const u = state.user;
    document.getElementById('nav-my-btn').hidden = !u;
    document.getElementById('nav-hr-btn').hidden = !(u && (u.role === 'hr' || u.role === 'admin'));
    document.getElementById('nav-admin-btn').hidden = !(u && u.role === 'admin');
    document.getElementById('footer-auth-link').textContent = u ? 'My Applications' : 'Sign In';
    document.getElementById('footer-auth-link').dataset.nav = u ? 'my' : 'auth';

    const authSlot = document.getElementById('topbar-auth');
    if (u) {
      const initial = (u.firstName || u.name || 'U')[0].toUpperCase();
      authSlot.innerHTML = `
        <div class="user-chip">
          <span class="user-avatar">${esc(initial)}</span>
          <span>${esc(u.firstName)}</span>
          ${u.role !== 'user' ? `<span class="role-pill-sm ${esc(u.role)}">${esc(u.role)}</span>` : ''}
          ${!u.verified ? `<span class="role-pill-sm" style="background:rgba(245,158,11,0.22);color:#fde68a;">Unverified</span>` : ''}
          ${u.mfaEnabled && !state.mfaVerified ? `<span class="role-pill-sm" style="background:rgba(245,158,11,0.22);color:#fde68a;">MFA Pending</span>` : ''}
        </div>
        <button type="button" class="btn-nav-ghost" id="btn-logout">Logout</button>`;
      document.getElementById('btn-logout').addEventListener('click', handleLogout);
    } else {
      authSlot.innerHTML = `<button type="button" class="btn-nav-primary" id="btn-open-auth">Sign In / Register</button>`;
      document.getElementById('btn-open-auth').addEventListener('click', () => {
        state.authTab = 'login';
        navigate('auth');
      });
    }

    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.nav === state.view));
  }

  function navigate(view) {
    if (view === 'hr' && !(state.user && (state.user.role === 'hr' || state.user.role === 'admin'))) {
      showToast('HR Dashboard access is restricted to Admins and authorized HR staff.');
      view = state.user ? 'apply' : 'auth';
    }
    if (view === 'admin' && !(state.user && state.user.role === 'admin')) {
      showToast('Admin Panel is restricted to Administrators.');
      view = state.user ? 'apply' : 'auth';
    }
    if ((view === 'hr' || view === 'admin') && state.user) {
      const needsEnrollment = state.mfaRequiredForPrivileged && !state.user.mfaEnabled;
      const needsVerification = state.user.mfaEnabled && !state.mfaVerified;
      if (needsEnrollment || needsVerification) {
        state.authTab = 'mfa';
        view = 'auth';
      }
    }
    if (view === 'my' && !state.user) view = 'auth';

    state.view = view;
    document.getElementById('main-nav').classList.remove('open');
    document.getElementById('mobile-menu-btn').setAttribute('aria-expanded', 'false');
    document.querySelectorAll('.view-section').forEach((el) => (el.hidden = true));
    document.getElementById(`view-${view}`).hidden = false;
    window.location.hash = view;
    syncShell();
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (view === 'home') renderHomeView();
    if (view === 'apply') renderApplyView();
    if (view === 'about') renderAboutView();
    if (view === 'auth') renderAuthView();
    if (view === 'my') renderMyApplicationsView();
    if (view === 'hr') renderHrView();
    if (view === 'admin') renderAdminView();
  }

  // ---------------------------------------------------------------------------
  // VIEW 0: Animated Glassmorphic Hero Landing Page
  // ---------------------------------------------------------------------------
  function renderHomeView() {
    const s = state.settings;
    const container = document.getElementById('view-home');
    if (!container) return;

    const openRolesCount = state.roles.filter((r) => r.open).length;
    const isOpen = Boolean(s.applicationsOpen);
    const canApply = isOpen && openRolesCount > 0;
    const trackCount = state.roles.length;

    container.innerHTML = `
      <div class="landing-hero">
        <div class="hero-grid-overlay" aria-hidden="true"></div>
        <div class="hero-aurora hero-aurora-1" aria-hidden="true"></div>
        <div class="hero-aurora hero-aurora-2" aria-hidden="true"></div>

        <div class="landing-hero-inner">
          <div>
            <div class="hero-live-pill hero-stagger-1">
              <span class="pulse-dot ${canApply ? '' : 'closed'}" aria-hidden="true"></span>
              <span>${canApply ? `Cohort 2026 Open • ${openRolesCount} ${openRolesCount === 1 ? 'role' : 'roles'} accepting applications` : isOpen ? 'Cohort 2026 is open • No roles currently available' : 'Cohort 2026 applications are closed'}</span>
            </div>

            <h1 class="landing-title hero-stagger-2">
              Build practical skills.<br />
              Grow with<br />
              <span class="gradient-text">${esc(s.companyName || 'M-Square Devs')}</span>
            </h1>

            <p class="landing-subtitle hero-stagger-3">
              <strong>${esc(s.tagline || 'Innovating Ideas. Building Solutions. Empowering Futures.')}</strong><br />
              A remote, learning-focused ${esc(s.internshipDuration || '16 weeks')} internship for university students, fresh graduates, and emerging designers ready to turn curiosity into capability.
            </p>

            <div class="landing-cta-row hero-stagger-4">
              <button type="button" class="btn-hero-primary" id="hero-start-apply">
                <span>${canApply ? 'Start your application' : 'View application details'}</span>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
              </button>
              <button type="button" class="btn-hero-glass" id="hero-explore-roles">Explore internship tracks</button>
            </div>

            <div class="hero-stats-glass hero-stagger-5">
              <div class="hero-stat-tile"><strong>${canApply ? openRolesCount : 0}</strong><span>Roles accepting</span></div>
              <div class="hero-stat-tile"><strong>${esc(s.recruitmentType || 'Remote')}</strong><span>Work mode</span></div>
              <div class="hero-stat-tile"><strong>${esc(s.internshipDuration || '16 Weeks')}</strong><span>Duration</span></div>
              <div class="hero-stat-tile"><strong>${esc(s.weeklyCommitment || '6–8 hrs/wk')}</strong><span>Commitment</span></div>
            </div>
          </div>

          <div class="hero-visual-stack">
            <div class="hero-float-chip hero-float-chip-top">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#22d3ee" stroke-width="2.2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
              <div><strong>Verified &amp; Secure</strong><span>OTP Auth &amp; Protected CVs</span></div>
            </div>

            <div class="hero-glass-showcase">
              <img src="/api/brand-assets/banner" alt="M-Square Devs Official Banner" />
            </div>

            <div class="hero-float-chip hero-float-chip-bottom">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6ee7b7" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>
              <div><strong>${trackCount} Internship ${trackCount === 1 ? 'Track' : 'Tracks'}</strong><span>Tech &amp; Creative Design</span></div>
            </div>

            <div class="hero-unpaid-strip">
              <strong>Transparency Notice:</strong> This is an <strong>UNPAID, learning-focused internship</strong> (no salary or stipend). Submitting an application does not promise a permanent job or guarantee employment.
            </div>
          </div>
        </div>

        <div class="hero-scroll-cue" aria-hidden="true">
          <span>Scroll to explore</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="6 9 12 15 18 9"/></svg>
        </div>
      </div>

      <section class="landing-section">
        <div class="landing-section-head">
          <span class="landing-eyebrow">Open Tracks</span>
          <h2>Choose Your Internship Track</h2>
          <p>Click any role card to inspect full requirements, responsibilities, and tools before you apply.</p>
        </div>

        <div class="role-spec-grid">
          ${state.roles.map((r) => `
            <article class="role-spec-card" data-home-role="${esc(r.id)}" tabindex="0" role="button" aria-label="View ${esc(r.title)} specifications">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div class="role-icon">${ROLE_ICONS[r.id] || ''}</div>
                <span class="badge ${r.open ? 'badge-open' : 'badge-closed'}">${esc(r.effectiveStatus || (r.open ? 'open' : 'closed'))}</span>
              </div>
              <h3>${esc(r.title)}</h3>
              <p>${esc(r.shortDesc)}</p>
              <div class="tool-tags">${(r.tools || []).slice(0, 4).map((t) => `<span class="tool-tag">${esc(t)}</span>`).join('')}</div>
              <div style="display:flex;justify-content:space-between;align-items:center;padding-top:6px;border-top:1px solid rgba(148,163,184,0.2);">
                <span style="font-size:0.78rem;font-weight:700;color:#4f46e5;">Form v${esc(r.activeFormVersion || 1)}</span>
                <span style="font-size:0.83rem;font-weight:700;color:#2563eb;">Inspect Specs →</span>
              </div>
            </article>`).join('')}
        </div>
      </section>

      <section class="landing-section" style="padding-top:8px;">
        <div class="landing-section-head">
          <span class="landing-eyebrow">How It Works</span>
          <h2>Four Simple Steps to Apply</h2>
          <p>Fast, transparent, mobile-friendly, and backed by instant email confirmation.</p>
        </div>
        <div class="steps-glass-grid">
          <div class="step-glass-card"><span class="step-glass-num">1</span><h3>Create Account &amp; Verify</h3><p>Register and enter the 6-digit verification code sent to your email (valid for 5 minutes).</p></div>
          <div class="step-glass-card"><span class="step-glass-num">2</span><h3>Select Your Track</h3><p>Pick your preferred role and unlock its tailored technical or creative assessment questions.</p></div>
          <div class="step-glass-card"><span class="step-glass-num">3</span><h3>Submit Profile &amp; Documents</h3><p>Share your Dual/Tri semester details, availability, declarations, a PDF CV (max 10 MB), and one recent formal photograph.</p></div>
          <div class="step-glass-card"><span class="step-glass-num">4</span><h3>Review &amp; Next Steps</h3><p>Receive an instant confirmation email with your Reference ID and full role requirements.</p></div>
        </div>
      </section>

      <section class="landing-section" style="padding-top:8px;padding-bottom:74px;">
        <div class="closing-cta-glass">
          <h2>Ready to Grow With ${esc(s.companyName || 'M-Square Devs')}?</h2>
          <p>Bring your curiosity, consistency, and willingness to learn. Start your Internship Recruitment 2026 application in minutes.</p>
          <div style="display:flex;flex-wrap:wrap;gap:12px;justify-content:center;">
            <button type="button" class="btn-hero-primary" id="home-bottom-apply">Apply Now →</button>
            <a class="btn-hero-glass" href="${safeHrefAttr(`mailto:${s.officialEmail || 'm2devs.official@gmail.com'}`, true)}">Official Contact: ${esc(s.officialEmail || 'm2devs.official@gmail.com')}</a>
          </div>
        </div>
      </section>`;

    document.getElementById('hero-start-apply')?.addEventListener('click', () => navigate('apply'));
    document.getElementById('home-bottom-apply')?.addEventListener('click', () => navigate('apply'));
    document.getElementById('hero-explore-roles')?.addEventListener('click', () => navigate('about'));
    container.querySelectorAll('[data-home-role]').forEach((card) => {
      card.addEventListener('click', () => openRoleSpecModal(card.dataset.homeRole));
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRoleSpecModal(card.dataset.homeRole); } });
    });
  }

  async function handleLogout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    state.user = null;
    state.mfaVerified = true;
    showToast('Signed out successfully');
    navigate('apply');
  }

  // ---------------------------------------------------------------------------
  // Dynamic & Legacy Field Renderer (All 11 types + scale)
  // ---------------------------------------------------------------------------
  function renderField(f) {
    const name = f.id || f.name;
    const type = f.type;
    const val = state.values[name];
    const req = f.required ? '<span class="req">*</span>' : '<span class="opt">(Optional)</span>';
    const full = f.fullWidth || f.full ? 'field-full' : '';
    const helpText = f.description || f.help || '';
    const help = helpText ? `<p class="field-help">${esc(helpText)}</p>` : '';

    if (['short_text', 'text', 'email', 'phone', 'tel', 'url', 'date', 'number'].includes(type)) {
      const htmlType = type === 'short_text' ? 'text' : type === 'phone' ? 'tel' : type;
      return `
        <div class="field-group ${full}" data-field="${esc(name)}">
          <label class="field-label" for="f-${esc(name)}">${esc(f.label)} ${req}</label>
          ${help}
          <input id="f-${esc(name)}" name="${esc(name)}" type="${esc(htmlType)}" class="input"
            placeholder="${esc(f.placeholder || '')}" value="${esc(val || '')}"
            ${f.readonly ? 'readonly' : ''}
            ${f.validation?.min !== undefined ? `min="${esc(f.validation.min)}"` : ''}
            ${f.validation?.max !== undefined ? `max="${esc(f.validation.max)}"` : ''} />
          <span class="field-error" role="alert"></span>
        </div>`;
    }

    if (type === 'long_text' || type === 'textarea') {
      return `
        <div class="field-group ${full}" data-field="${esc(name)}">
          <label class="field-label" for="f-${esc(name)}">${esc(f.label)} ${req}</label>
          ${help}
          <textarea id="f-${esc(name)}" name="${esc(name)}" class="textarea" placeholder="${esc(f.placeholder || 'Write your answer clearly...')}">${esc(val || '')}</textarea>
          <span class="field-error" role="alert"></span>
        </div>`;
    }

    if (type === 'dropdown' || type === 'select') {
      return `
        <div class="field-group ${full}" data-field="${esc(name)}">
          <label class="field-label" for="f-${esc(name)}">${esc(f.label)} ${req}</label>
          ${help}
          <select id="f-${esc(name)}" name="${esc(name)}" class="select">
            <option value="">— Select —</option>
            ${(f.options || []).map((o) => `<option value="${esc(o)}" ${val === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
          </select>
          <span class="field-error" role="alert"></span>
        </div>`;
    }

    if (type === 'radio') {
      return `
        <fieldset class="field-group ${full}" data-field="${esc(name)}" style="border:0;margin:0;padding:0;">
          <legend class="field-label">${esc(f.label)} ${req}</legend>
          ${help}
          <div class="choice-grid">
            ${(f.options || [])
              .map(
                (o) => `<label class="chip radio ${val === o ? 'selected' : ''}">
                  <input type="radio" name="${esc(name)}" value="${esc(o)}" ${val === o ? 'checked' : ''} />
                  <span class="chip-dot"></span><span>${esc(o)}</span>
                </label>`
              )
              .join('')}
          </div>
          <span class="field-error" role="alert"></span>
        </fieldset>`;
    }

    if (type === 'checkbox' || type === 'checkboxes') {
      const arr = Array.isArray(val) ? val : [];
      const hasOther = arr.includes('Other');
      return `
        <fieldset class="field-group ${full}" data-field="${esc(name)}" style="border:0;margin:0;padding:0;">
          <legend class="field-label">${esc(f.label)} ${req}</legend>
          ${help}
          <div class="choice-grid">
            ${(f.options || [])
              .map(
                (o) => `<label class="chip ${arr.includes(o) ? 'selected' : ''}">
                  <input type="checkbox" name="${esc(name)}" value="${esc(o)}" ${arr.includes(o) ? 'checked' : ''} />
                  <span class="chip-dot"></span><span>${esc(o)}</span>
                </label>`
              )
              .join('')}
            ${f.allowOther ? `<label class="chip ${hasOther ? 'selected' : ''}"><input type="checkbox" name="${esc(name)}" value="Other" ${hasOther ? 'checked' : ''} /><span class="chip-dot"></span><span>Other</span></label>` : ''}
          </div>
          ${f.allowOther ? `<div id="other-wrap-${esc(name)}" style="margin-top:8px;${hasOther ? '' : 'display:none;'}"><input type="text" class="input" data-other-text="${esc(name)}" placeholder="Please specify..." value="${esc(state.otherTexts[name] || '')}" /></div>` : ''}
          <span class="field-error" role="alert"></span>
        </fieldset>`;
    }

    if (type === 'scale') {
      return `
        <fieldset class="field-group ${full}" data-field="${esc(name)}" style="border:0;margin:0;padding:0;">
          <legend class="field-label">${esc(f.label)} ${req}</legend>
          ${help}
          <div class="scale-buttons">
            ${[1, 2, 3, 4, 5].map((n) => `<label class="scale-btn ${Number(val) === n ? 'selected' : ''}"><input type="radio" name="${esc(name)}" value="${n}" ${Number(val) === n ? 'checked' : ''} />${n}</label>`).join('')}
          </div>
          <div class="scale-labels"><span>1 — Beginner</span><span>5 — Advanced</span></div>
          <span class="field-error" role="alert"></span>
        </fieldset>`;
    }

    if (type === 'file') {
      const fObj = state.extraFiles[name];
      return `
        <div class="field-group ${full}" data-field="${esc(name)}">
          <label class="field-label" for="f-file-${esc(name)}">${esc(f.label)} ${req}</label>
          ${help}
          <input id="f-file-${esc(name)}" type="file" accept=".pdf,application/pdf" class="input" data-extra-file="${esc(name)}" />
          ${fObj ? `<span class="badge badge-open" style="margin-top:4px;width:fit-content;">Attached: ${esc(fObj.name)} (${formatBytes(fObj.size)})</span>` : ''}
          <span class="field-error" role="alert"></span>
        </div>`;
    }

    return '';
  }

  // ---------------------------------------------------------------------------
  // VIEW 1: Apply Portal
  // ---------------------------------------------------------------------------
  async function renderApplyView() {
    const s = state.settings;
    const container = document.getElementById('view-apply');

    if (state.submittedReceipt) {
      const rec = state.submittedReceipt;
      container.innerHTML = `
        <div class="container-fluid" style="max-width:860px;margin:0 auto;">
          <div class="card card-accent-top" style="text-align:center;">
            <div style="background:linear-gradient(135deg,#050b1c,#0e1e42);padding:38px 28px;color:#fff;">
              <div style="width:68px;height:68px;border-radius:50%;margin:0 auto 14px;background:linear-gradient(135deg,#06b6d4,#10b981);display:flex;align-items:center;justify-content:center;">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"><polyline points="20 6 9 17 4 12"/></svg>
              </div>
              <h1 style="margin:0 0 8px;font-size:1.6rem;">Application Submitted Successfully!</h1>
              <span class="badge badge-cyan" style="font-size:0.82rem;padding:5px 14px;">Reference ID: ${esc(rec.refId)}</span>
            </div>
            <div class="section-body" style="text-align:left;">
              <div class="callout callout-info" style="white-space:pre-line;line-height:1.65;">${esc(s.confirmationMessage)}</div>
              <div class="detail-grid" style="margin-bottom:20px;">
                <div class="detail-cell"><small>Applicant</small><div><strong>${esc(rec.fullName)}</strong></div></div>
                <div class="detail-cell"><small>Position Applied (v${esc(rec.formVersion || 1)})</small><div><strong>${esc(rec.positionTitle)}</strong></div></div>
                <div class="detail-cell"><small>Academic System</small><div>${esc(rec.academicSystemLabel)}</div></div>
                <div class="detail-cell"><small>CV Uploaded</small><div>${esc(rec.cvFileName)} (${formatBytes(rec.cvFileSize)})</div></div>
              </div>
              <div class="callout ${rec.emailSent ? 'callout-ok' : 'callout-warn'}">
                Confirmation email with <strong>${esc(rec.positionTitle)}</strong> requirements ${rec.emailSent ? `queued/sent to <strong>${esc(rec.email)}</strong>.` : `could not be sent — contact <a href="${safeHrefAttr(`mailto:${s.supportEmail}`, true)}">${esc(s.supportEmail)}</a>.`}
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;">
                <button type="button" class="btn btn-primary" id="btn-go-my">View My Applications</button>
                <button type="button" class="btn btn-secondary" id="btn-new-app">Apply for Another Role</button>
              </div>
            </div>
          </div>
        </div>`;
      document.getElementById('btn-go-my').addEventListener('click', () => navigate('my'));
      document.getElementById('btn-new-app').addEventListener('click', () => { resetDraft(); renderApplyView(); });
      return;
    }

    if (state.step === 2 && state.roleId) {
      try { await ensureRoleFormLoaded(state.roleId); } catch (err) { showToast(err.message); }
    }

    const activeRole = state.roles.find((r) => r.id === state.roleId);
    const pct = Math.round(((state.step + 1) / 5) * 100);
    const stepTitles = ['Personal Information', 'Position Selection', activeRole ? `${activeRole.sectionCode}: ${activeRole.title}` : 'Role Assessment', 'Availability & Commitment', 'CV Upload & Declaration'];

    let authCardHtml = '';
    if (!state.user) {
      authCardHtml = `<div class="auth-status-card warn"><strong>Sign In Required to Submit</strong>Create an account and verify your email with a 6-digit code.<button type="button" class="btn btn-primary btn-sm" style="width:100%;margin-top:9px;" id="side-auth-btn">Sign In / Register</button></div>`;
    } else if (!state.user.verified) {
      authCardHtml = `<div class="auth-status-card warn"><strong>Email Not Verified</strong>Verify <b>${esc(state.user.email)}</b> before submitting.<button type="button" class="btn btn-primary btn-sm" style="width:100%;margin-top:9px;" id="side-verify-btn">Enter 6-Digit Code</button></div>`;
    } else {
      authCardHtml = `<div class="auth-status-card ok"><strong>✓ Verified Applicant</strong>Signed in as ${esc(state.user.email)}</div>`;
    }

    container.innerHTML = `
      <div class="hero-full">
        <div class="hero-inner">
          <div class="hero-banner-frame"><img src="/api/brand-assets/banner" alt="M-Square Devs Official Banner" /></div>
          <div class="hero-info">
            <span class="hero-badge ${s.applicationsOpen ? '' : 'closed'}">${s.applicationsOpen ? '● Applications Open — 2026 Cohort' : '● Applications Currently Closed'}</span>
            <h1 class="hero-title">${esc(s.companyName)} ${esc(s.recruitmentTitle)}</h1>
            <p class="hero-tagline">${esc(s.tagline)}</p>
            <div class="hero-meta-grid">
              <div class="meta-tile"><span class="meta-label">Mode</span><span class="meta-value">${esc(s.recruitmentType)}</span></div>
              <div class="meta-tile"><span class="meta-label">Compensation</span><span class="meta-value cyan">UNPAID (No Stipend)</span></div>
              <div class="meta-tile"><span class="meta-label">Duration</span><span class="meta-value">${esc(s.internshipDuration)}</span></div>
              <div class="meta-tile"><span class="meta-label">Weekly Commitment</span><span class="meta-value">${esc(s.weeklyCommitment)}</span></div>
            </div>
            <div class="hero-notice">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>
              <div>${esc(s.unpaidNotice)}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="container-fluid">
        ${!s.applicationsOpen ? `<div class="callout callout-error"><strong>Applications are currently closed.</strong> Contact <a href="${safeHrefAttr(`mailto:${s.officialEmail}`, true)}">${esc(s.officialEmail)}</a>.</div>` : ''}
        <div class="apply-layout">
          <aside class="apply-sidebar">
            <div class="sidebar-progress-top"><span>Step ${state.step + 1} of 5</span><span>${pct}%</span></div>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
            <ol class="side-stepper">
              ${stepTitles.map((t, i) => `<li class="side-step ${i === state.step ? 'active' : i <= state.maxReached ? 'done' : ''}" data-step="${i}" tabindex="0"><span class="side-step-num">${i < state.step ? '✓' : i + 1}</span><span>${esc(t)}</span></li>`).join('')}
            </ol>
            ${authCardHtml}
            <button type="button" class="btn btn-secondary btn-sm" style="width:100%;margin-top:10px;" id="side-about-roles-btn">View Role Specifications</button>
          </aside>
          <form id="app-step-form" novalidate>${buildStepCardHtml()}</form>
        </div>
      </div>`;

    document.getElementById('side-auth-btn')?.addEventListener('click', () => { state.authTab = 'login'; navigate('auth'); });
    document.getElementById('side-verify-btn')?.addEventListener('click', () => { state.authTab = 'verify'; navigate('auth'); });
    document.getElementById('side-about-roles-btn')?.addEventListener('click', () => navigate('about'));
    container.querySelectorAll('.side-step').forEach((li) => {
      const go = () => {
        const target = Number(li.dataset.step);
        if (target < state.step || (target <= state.maxReached && (target < 2 || state.roleId))) {
          state.step = target;
          saveDraft();
          renderApplyView();
        }
      };
      li.addEventListener('click', go);
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });

    bindApplyFormEvents();
  }

  function buildStepCardHtml() {
    let eyebrow = '', title = '', desc = '', body = '', nextLbl = 'Continue';

    if (state.step === 0) {
      eyebrow = 'Section 1 of 5';
      title = 'Personal Information';
      desc = 'Tell us about yourself and your academic background.';
      const isTri = state.academicSystem === 'tri';
      const yearOptions = ['1st Year', '2nd Year', '3rd Year', '4th Year', 'Fresh Graduate', 'Master’s Student', 'Self-Taught / Other'];
      const semOptions = getSemesterOptions(state.academicSystem, state.values.studyYear);

      body = `
        <div class="field-grid">
          ${[
            { id: 'fullName', type: 'text', label: 'Full Name', placeholder: 'Enter your full name', required: true },
            { id: 'email', type: 'email', label: 'Email Address', placeholder: 'Enter your email address', required: true, readonly: Boolean(state.user?.verified) },
            { id: 'phone', type: 'phone', label: 'Phone Number / WhatsApp', placeholder: 'Enter your WhatsApp number', required: true },
            { id: 'location', type: 'text', label: 'Current Location', placeholder: 'Enter your current location', required: true },
            { id: 'university', type: 'text', label: 'University / Institution', placeholder: 'Enter your university or institution', required: true },
            { id: 'department', type: 'text', label: 'Department', placeholder: 'Enter your department', required: true },
          ].map(renderField).join('')}

          <div class="academic-box">
            <div class="academic-box-head">
              <span class="academic-box-title">Academic System (Year &amp; Semester Calculation) <span class="req">*</span></span>
              <span class="academic-hint">${isTri ? 'Tri-Semester: 1–12 Semesters • 1–4 Years' : 'Dual / Bi-Semester: 1–8 Semesters • 1–4 Years'}</span>
            </div>
            <div class="segmented-toggle">
              <label class="seg-option ${!isTri ? 'selected' : ''}"><input type="radio" name="academicSystem" value="dual" ${!isTri ? 'checked' : ''} /><div><strong>Dual (Bi-Semester)</strong><small>2 semesters per year (1–8 total)</small></div></label>
              <label class="seg-option ${isTri ? 'selected' : ''}"><input type="radio" name="academicSystem" value="tri" ${isTri ? 'checked' : ''} /><div><strong>Tri-Semester</strong><small>3 semesters per year (1–12 total)</small></div></label>
            </div>
            <div class="field-grid">
              <div class="field-group" data-field="studyYear">
                <label class="field-label" for="f-studyYear">Current Study Year <span class="req">*</span></label>
                <select id="f-studyYear" name="studyYear" class="select"><option value="">— Select Year —</option>${yearOptions.map((y) => `<option value="${esc(y)}" ${state.values.studyYear === y ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select>
                <span class="field-error"></span>
              </div>
              <div class="field-group" data-field="semester">
                <label class="field-label" for="f-semester">Current Semester ${['1st Year', '2nd Year', '3rd Year', '4th Year'].includes(state.values.studyYear) ? '<span class="req">*</span>' : '<span class="opt">(Optional)</span>'}</label>
                <select id="f-semester" name="semester" class="select"><option value="">— ${isTri ? 'Select Semester (1–12)' : 'Select Semester (1–8)'} —</option>${semOptions.map((sm) => `<option value="${esc(sm)}" ${state.values.semester === sm ? 'selected' : ''}>${esc(sm)}</option>`).join('')}</select>
                <span class="field-error"></span>
              </div>
            </div>
          </div>

          ${[
            { id: 'linkedinUrl', type: 'url', label: 'LinkedIn Profile URL', placeholder: 'https://linkedin.com/in/yourname', required: false },
            { id: 'githubUrl', type: 'url', label: 'GitHub Profile URL', placeholder: 'https://github.com/yourusername', required: false },
            { id: 'portfolioUrl', type: 'url', label: 'Portfolio URL (if available)', placeholder: 'https://yourportfolio.com', required: false },
            { id: 'referralSource', type: 'dropdown', label: 'How did you hear about us?', options: ['LinkedIn', 'Facebook / Social Media', 'University / Campus Group', 'Friend / Referral', 'M-Square Devs Website', 'Job Board', 'Other'], required: false },
          ].map(renderField).join('')}
        </div>`;
      nextLbl = 'Next: Choose Position';
    } else if (state.step === 1) {
      eyebrow = 'Section 2 of 5';
      title = 'Internship Position Selection';
      desc = 'Select one role below — you will automatically be routed to its live role-specific form.';
      body = `
        <div class="field-group" data-field="roleId">
          <div class="role-grid">
            ${state.roles.map((r) => {
              const selected = state.roleId === r.id;
              const deadlineNote = r.closeAt ? `Deadline: ${new Date(r.closeAt).toLocaleDateString()}` : '';
              return `
                <label class="role-card ${selected ? 'selected' : ''} ${r.open ? '' : 'closed'}" data-role-card="${esc(r.id)}">
                  <input type="radio" name="position" value="${esc(r.id)}" ${selected ? 'checked' : ''} ${r.open ? '' : 'disabled'} />
                  <span class="role-icon">${ROLE_ICONS[r.id] || ''}</span>
                  <span style="flex:1;min-width:0;">
                    <span class="role-title">${esc(r.title)}</span>
                    <span class="role-desc">${esc(r.shortDesc)}</span>
                    <span class="role-meta-row">
                      <span class="badge ${r.open ? 'badge-open' : 'badge-closed'}">${esc(r.effectiveStatus || (r.open ? 'open' : 'closed'))}</span>
                      <span class="badge badge-indigo">Form v${esc(r.activeFormVersion || 1)}</span>
                      ${deadlineNote ? `<span style="font-size:0.72rem;color:#64748b;">${esc(deadlineNote)}</span>` : ''}
                      <button type="button" class="btn btn-secondary btn-sm" data-preview-role="${esc(r.id)}" style="margin-left:auto;">Specs</button>
                    </span>
                  </span>
                </label>`;
            }).join('')}
          </div>
          <span class="field-error"></span>
        </div>`;
      const activeRole = state.roles.find((r) => r.id === state.roleId);
      nextLbl = activeRole ? `Continue to ${activeRole.title}` : 'Next: Role Questions';
    } else if (state.step === 2) {
      const role = state.roles.find((r) => r.id === state.roleId) || state.roles[0];
      const formDef = state.activeFormCache[role.id];
      const visibleFields = (formDef?.fields || []).filter((f) => evaluateCondition(f.showIf, state.values));
      eyebrow = `Section ${role.sectionCode} • Form v${formDef?.version || role.activeFormVersion || 1}`;
      title = role.title;
      desc = role.shortDesc;
      body = `<div class="field-grid">${visibleFields.map(renderField).join('') || '<p class="empty-state">Loading form questions...</p>'}</div>`;
      nextLbl = 'Next: Availability';
    } else if (state.step === 3) {
      eyebrow = 'Section 4 of 5 • All Applicants';
      title = 'Availability & Commitment';
      desc = `Confirm your availability for this ${state.settings.internshipDuration} remote, unpaid internship.`;
      body = `<div class="field-grid">${getAvailabilityQuestions().map(renderField).join('')}</div>`;
      nextLbl = 'Next: CV & Declaration';
    } else if (state.step === 4) {
      eyebrow = 'Section 5 of 5 • Final Step';
      title = 'CV Upload & Declaration';
      desc = `Upload your updated PDF CV (max ${MAX_PDF_MB} MB), one recent formal photograph, and confirm all 5 declarations to submit.`;
      const checkedCount = state.declarations.filter(Boolean).length;
      body = `
        <div class="field-grid">
          <div class="field-group field-full" data-field="cvFile">
            <span class="field-label">Upload your updated CV/Resume <span class="req">*</span></span>
            <p class="field-help">Accepted format: <strong>PDF only</strong> • Max files: <strong>1</strong> • Max size: <strong>${MAX_PDF_MB} MB</strong></p>
            <div class="upload-zone" id="upload-zone">
              <input type="file" id="cv-file-input" accept=".pdf,application/pdf" />
              <div style="font-size:1.8rem;margin-bottom:4px;">📄</div>
              <strong style="color:#091530;">Drag &amp; drop your PDF here, or click to browse</strong>
              <p class="field-help" style="margin-top:4px;">Security scanned server-side; losslessly compressed for storage when this reduces file size</p>
            </div>
            ${state.cvFile ? `<div class="file-preview"><div><strong>${esc(state.cvFile.name)}</strong> <span class="badge badge-open">${formatBytes(state.cvFile.size)}</span></div><button type="button" class="btn btn-danger btn-sm" id="remove-cv-btn">Remove</button></div>` : ''}
            <span class="field-error"></span>
          </div>
          <div class="field-group field-full" data-field="applicantPhoto">
            <label class="field-label" for="applicant-photo-input">Upload one recent formal photograph <span class="req">*</span></label>
            <p class="field-help">Accepted formats: JPEG or PNG • Maximum size: ${MAX_APPLICANT_PHOTO_MB} MB</p>
            <input id="applicant-photo-input" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" class="input" />
            ${state.applicantPhoto ? `<div class="file-preview"><div><strong>${esc(state.applicantPhoto.name)}</strong> <span class="badge badge-open">${formatBytes(state.applicantPhoto.size)}</span></div><button type="button" class="btn btn-danger btn-sm" id="remove-applicant-photo-btn">Remove</button></div>` : ''}
            <span class="field-error" role="alert"></span>
          </div>
          <div class="field-group field-full" data-field="declarations">
            <div class="decl-box">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span class="field-label">Applicant Declaration <span class="req">*</span></span>
                <span class="badge ${checkedCount === 5 ? 'badge-open' : 'badge-slate'}" id="decl-count">${checkedCount}/5 confirmed</span>
              </div>
              <div class="decl-list">
                ${DECLARATIONS.map((d, i) => `<label class="decl-item ${state.declarations[i] ? 'checked' : ''}"><input type="checkbox" data-decl="${i}" ${state.declarations[i] ? 'checked' : ''} /><span>${esc(d)}</span></label>`).join('')}
              </div>
            </div>
            <span class="field-error"></span>
          </div>
          <div class="field-group field-full">
            <label class="field-label" for="f-comments">Additional Comments or Questions <span class="opt">(Optional)</span></label>
            <textarea id="f-comments" class="textarea" placeholder="Anything else you want our team to know?">${esc(state.comments)}</textarea>
          </div>
        </div>`;
      nextLbl = 'Submit Application';
    }

    return `
      <div class="card card-accent-top">
        <div class="section-header"><span class="section-eyebrow">${esc(eyebrow)}</span><h2 class="section-title">${esc(title)}</h2><p class="section-desc">${esc(desc)}</p></div>
        <div class="section-body">${body}</div>
        <div class="section-footer">
          <div style="display:flex;gap:8px;align-items:center;">
            ${state.step > 0 ? `<button type="button" class="btn btn-secondary" id="btn-prev">← Back</button>` : ''}
            <button type="button" class="btn btn-secondary btn-sm" id="btn-clear">Clear Draft</button>
          </div>
          <button type="submit" class="btn btn-primary" id="btn-next">${esc(nextLbl)} ${state.step < 4 ? '→' : '✓'}</button>
        </div>
      </div>`;
  }

  function bindApplyFormEvents() {
    const form = document.getElementById('app-step-form');
    if (!form) return;

    form.querySelectorAll('input[name="academicSystem"]').forEach((r) =>
      r.addEventListener('change', () => { state.academicSystem = r.value === 'tri' ? 'tri' : 'dual'; state.values.semester = ''; saveDraft(); renderApplyView(); })
    );
    form.querySelector('#f-studyYear')?.addEventListener('change', (e) => { state.values.studyYear = e.target.value; state.values.semester = ''; saveDraft(); renderApplyView(); });
    form.querySelector('#f-semester')?.addEventListener('change', (e) => {
      state.values.semester = e.target.value;
      if (e.target.value && !state.values.studyYear) state.values.studyYear = inferYearFromSemester(state.academicSystem, e.target.value);
      saveDraft();
    });

    const maybeReevaluateConditionals = () => {
      if (state.step !== 2) return;
      const fields = state.activeFormCache[state.roleId]?.fields || [];
      if (fields.some((f) => f.showIf && f.showIf.fieldId)) renderApplyView();
    };

    form.querySelectorAll('input[type="text"], input[type="email"], input[type="tel"], input[type="url"], input[type="date"], input[type="number"], textarea, select').forEach((el) => {
      if (el.id === 'f-studyYear' || el.id === 'f-semester') return;
      if (el.dataset.otherText) {
        el.addEventListener('input', () => { state.otherTexts[el.dataset.otherText] = el.value; saveDraft(); });
        return;
      }
      if (el.id === 'f-comments') {
        el.addEventListener('input', () => { state.comments = el.value; saveDraft(); });
        return;
      }
      el.addEventListener('input', () => { state.values[el.name] = el.value; clearErr(form, el.name); saveDraft(); });
      if (el.tagName === 'SELECT') {
        el.addEventListener('change', () => { state.values[el.name] = el.value; saveDraft(); maybeReevaluateConditionals(); });
      }
    });

    form.querySelectorAll('[data-extra-file]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const f = inp.files?.[0];
        if (!f) return;
        if (!/\.pdf$/i.test(f.name) || f.size > MAX_PDF_MB * 1024 * 1024) {
          setErr(form, inp.dataset.extraFile, `PDF only, max ${MAX_PDF_MB} MB.`);
          return;
        }
        state.extraFiles[inp.dataset.extraFile] = f;
        renderApplyView();
      })
    );

    form.querySelectorAll('[data-preview-role]').forEach((btn) =>
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openRoleSpecModal(btn.dataset.previewRole); })
    );
    form.querySelectorAll('input[name="position"]').forEach((r) =>
      r.addEventListener('change', async () => {
        state.roleId = r.value;
        saveDraft();
        try { await ensureRoleFormLoaded(r.value); } catch {}
        renderApplyView();
      })
    );
    form.querySelectorAll('input[type="radio"]').forEach((r) => {
      if (r.name === 'position' || r.name === 'academicSystem') return;
      r.addEventListener('change', () => {
        state.values[r.name] = r.value;
        form.querySelector(`[data-field="${r.name}"]`)?.querySelectorAll('.chip, .scale-btn').forEach((lbl) => lbl.classList.toggle('selected', lbl.querySelector('input')?.checked));
        clearErr(form, r.name);
        saveDraft();
        maybeReevaluateConditionals();
      });
    });
    form.querySelectorAll('input[type="checkbox"][name]').forEach((cb) =>
      cb.addEventListener('change', () => {
        const vals = Array.from(form.querySelectorAll(`input[type="checkbox"][name="${cb.name}"]:checked`)).map((x) => x.value);
        state.values[cb.name] = vals;
        cb.closest('.chip')?.classList.toggle('selected', cb.checked);
        const ow = document.getElementById(`other-wrap-${cb.name}`);
        if (ow) ow.style.display = vals.includes('Other') ? 'block' : 'none';
        clearErr(form, cb.name);
        saveDraft();
        maybeReevaluateConditionals();
      })
    );
    form.querySelectorAll('input[data-decl]').forEach((cb) =>
      cb.addEventListener('change', () => {
        state.declarations[Number(cb.dataset.decl)] = cb.checked;
        cb.closest('.decl-item')?.classList.toggle('checked', cb.checked);
        const c = state.declarations.filter(Boolean).length;
        const badge = document.getElementById('decl-count');
        if (badge) { badge.textContent = `${c}/5 confirmed`; badge.className = `badge ${c === 5 ? 'badge-open' : 'badge-slate'}`; }
        if (c === 5) clearErr(form, 'declarations');
        saveDraft();
      })
    );

    const fi = document.getElementById('cv-file-input');
    const uz = document.getElementById('upload-zone');
    if (fi && uz) {
      fi.addEventListener('change', () => { if (fi.files?.[0]) acceptCv(form, fi.files[0]); });
      ['dragenter', 'dragover'].forEach((ev) => uz.addEventListener(ev, (e) => { e.preventDefault(); uz.classList.add('dragover'); }));
      ['dragleave', 'drop'].forEach((ev) => uz.addEventListener(ev, (e) => { e.preventDefault(); uz.classList.remove('dragover'); }));
      uz.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.[0]) acceptCv(form, e.dataTransfer.files[0]); });
    }
    document.getElementById('remove-cv-btn')?.addEventListener('click', () => { state.cvFile = null; renderApplyView(); });
    document.getElementById('applicant-photo-input')?.addEventListener('change', (event) => {
      const file = event.target.files?.[0];
      if (file) acceptApplicantPhoto(form, file);
    });
    document.getElementById('remove-applicant-photo-btn')?.addEventListener('click', () => {
      state.applicantPhoto = null;
      renderApplyView();
    });
    document.getElementById('btn-prev')?.addEventListener('click', () => { state.step = Math.max(0, state.step - 1); saveDraft(); renderApplyView(); });
    document.getElementById('btn-clear')?.addEventListener('click', () => { if (confirm('Clear draft and reset the form?')) { resetDraft(); renderApplyView(); } });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!validateStep(form)) return;
      if (state.step < 4) {
        state.step += 1;
        state.maxReached = Math.max(state.maxReached, state.step);
        saveDraft();
        renderApplyView();
        return;
      }
      await submitApplication();
    });
  }

  function acceptCv(form, file) {
    if (!/\.pdf$/i.test(file.name)) return setErr(form, 'cvFile', 'Only PDF (.pdf) files are accepted.');
    if (file.size > MAX_PDF_MB * 1024 * 1024) return setErr(form, 'cvFile', `Maximum file size is ${MAX_PDF_MB} MB.`);
    state.cvFile = file;
    clearErr(form, 'cvFile');
    renderApplyView();
    showToast(`Attached ${file.name}`);
  }

  function acceptApplicantPhoto(form, file) {
    if (!/\.(?:jpe?g|png)$/i.test(file.name) || !['image/jpeg', 'image/png'].includes(file.type)) {
      return setErr(form, 'applicantPhoto', 'Choose a JPEG or PNG photograph.');
    }
    if (file.size > MAX_APPLICANT_PHOTO_MB * 1024 * 1024) {
      return setErr(form, 'applicantPhoto', `Maximum photo size is ${MAX_APPLICANT_PHOTO_MB} MB.`);
    }
    state.applicantPhoto = file;
    clearErr(form, 'applicantPhoto');
    renderApplyView();
    showToast(`Attached ${file.name}`);
  }

  function setErr(root, field, msg) {
    const g = root.querySelector(`[data-field="${field}"]`);
    if (!g) return;
    g.classList.add('has-error');
    const e = g.querySelector('.field-error');
    if (e) e.textContent = msg;
  }
  function clearErr(root, field) {
    const g = root.querySelector(`[data-field="${field}"]`);
    if (!g) return;
    g.classList.remove('has-error');
    const e = g.querySelector('.field-error');
    if (e) e.textContent = '';
  }

  function validateFieldList(form, fields) {
    let bad = null;
    for (const f of fields) {
      if (f.showIf && !evaluateCondition(f.showIf, state.values)) continue;
      const name = f.id || f.name;
      clearErr(form, name);
      if (f.type === 'file') {
        if (f.required && !state.extraFiles[name]) { setErr(form, name, 'Please attach a PDF file.'); bad = bad || name; }
        continue;
      }
      const val = state.values[name];
      if (f.type === 'checkbox' || f.type === 'checkboxes') {
        const arr = Array.isArray(val) ? val : [];
        if (f.required && !arr.length) { setErr(form, name, 'Please select at least one option.'); bad = bad || name; }
        else if (arr.includes('Other') && !(state.otherTexts[name] || '').trim()) { setErr(form, name, 'Please specify your Other option.'); bad = bad || name; }
        continue;
      }
      const str = String(val ?? '').trim();
      if (f.required && !str) { setErr(form, name, 'This field is required.'); bad = bad || name; continue; }
      if (!str) continue;
      if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(str)) { setErr(form, name, 'Enter a valid email address.'); bad = bad || name; }
      if (f.type === 'url' && !safeUrl(str)) { setErr(form, name, 'Enter a valid URL starting with https:// or http://'); bad = bad || name; }
    }
    if (bad) form.querySelector(`[data-field="${bad}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return !bad;
  }

  function validateStep(form) {
    if (state.step === 0) {
      const ok = validateFieldList(form, [
        { id: 'fullName', type: 'text', required: true },
        { id: 'email', type: 'email', required: true },
        { id: 'phone', type: 'phone', required: true },
        { id: 'location', type: 'text', required: true },
        { id: 'university', type: 'text', required: true },
        { id: 'department', type: 'text', required: true },
        { id: 'studyYear', type: 'dropdown', required: true },
        { id: 'linkedinUrl', type: 'url', required: false },
        { id: 'githubUrl', type: 'url', required: false },
        { id: 'portfolioUrl', type: 'url', required: false },
      ]);
      const needsSem = ['1st Year', '2nd Year', '3rd Year', '4th Year'].includes(state.values.studyYear);
      if (needsSem && !state.values.semester) { setErr(form, 'semester', 'Please select your current semester.'); return false; }
      return ok;
    }
    if (state.step === 1) {
      if (!state.roleId) { setErr(form, 'roleId', 'Please select one internship position.'); return false; }
      return true;
    }
    if (state.step === 2) return validateFieldList(form, state.activeFormCache[state.roleId]?.fields || []);
    if (state.step === 3) return validateFieldList(form, getAvailabilityQuestions());
    if (state.step === 4) {
      let ok = true;
      if (!state.cvFile) { setErr(form, 'cvFile', `Please upload your PDF CV/Resume (max ${MAX_PDF_MB} MB).`); ok = false; }
      if (!state.applicantPhoto) { setErr(form, 'applicantPhoto', 'Please upload one recent formal photograph.'); ok = false; }
      if (!state.declarations.every(Boolean)) { setErr(form, 'declarations', 'Please confirm all 5 declaration statements.'); ok = false; }
      return ok;
    }
    return true;
  }

  async function submitApplication() {
    if (!state.settings.applicationsOpen) return showToast('Applications are currently closed.');
    if (!state.user) { showToast('Please sign in and verify your email first.'); state.authTab = 'login'; return navigate('auth'); }
    if (!state.user.verified) { showToast('Please verify your email with the 6-digit code first.'); state.authTab = 'verify'; return navigate('auth'); }

    const btn = document.getElementById('btn-next');
    btn.disabled = true;
    btn.textContent = 'Submitting...';

    const formFields = state.activeFormCache[state.roleId]?.fields || [];
    const answersById = {};
    for (const f of formFields) {
      if (f.type === 'checkbox') {
        const arr = Array.isArray(state.values[f.id]) ? state.values[f.id] : [];
        answersById[f.id] = arr.map((x) => (x === 'Other' && state.otherTexts[f.id] ? `Other: ${state.otherTexts[f.id]}` : x));
      } else {
        answersById[f.id] = state.values[f.id] ?? '';
      }
    }

    const availabilityAnswers = {};
    for (const q of getAvailabilityQuestions()) {
      const v = state.values[q.id];
      availabilityAnswers[q.label] = Array.isArray(v)
        ? v.map((x) => (x === 'Other' && state.otherTexts[q.id] ? `Other: ${state.otherTexts[q.id]}` : x)).join(', ')
        : String(v ?? '').trim();
    }

    const fd = new FormData();
    fd.append('cv', state.cvFile);
    fd.append('applicantPhoto', state.applicantPhoto);
    Object.entries(state.extraFiles).forEach(([fieldId, file]) => fd.append(fieldId, file));
    fd.append('payload', JSON.stringify({
      positionId: state.roleId,
      fullName: state.values.fullName,
      email: state.values.email,
      phone: state.values.phone,
      location: state.values.location,
      university: state.values.university,
      department: state.values.department,
      academicSystem: state.academicSystem,
      studyYear: state.values.studyYear,
      semester: state.values.semester,
      linkedinUrl: state.values.linkedinUrl,
      githubUrl: state.values.githubUrl,
      portfolioUrl: state.values.portfolioUrl,
      referralSource: state.values.referralSource,
      comments: state.comments,
      declarationsAccepted: true,
      answersById,
      availabilityAnswers,
    }));

    try {
      const data = await api('/api/applications', { method: 'POST', body: fd });
      state.submittedReceipt = { ...data.application, emailSent: data.emailSent };
      localStorage.removeItem(DRAFT_KEY);
      showToast('Application submitted successfully!');
      renderApplyView();
    } catch (err) {
      showToast(err.message, 4500);
      btn.disabled = false;
      btn.textContent = 'Submit Application ✓';
    }
  }

  // ---------------------------------------------------------------------------
  // VIEW 2: About Page (Preserves Branding, Leadership Messages & Role Specs)
  // ---------------------------------------------------------------------------
  async function renderAboutView() {
    const s = state.settings;
    const container = document.getElementById('view-about');
    const renderLeadershipMessage = (message, highlights) => {
      let rendered = esc(message || '');
      highlights.forEach((phrase) => {
        const safePhrase = esc(phrase);
        rendered = rendered.replace(safePhrase, `<strong>${safePhrase}</strong>`);
      });
      return rendered;
    };
    container.innerHTML = `
      <div class="about-hero">
        <div class="about-hero-inner">
          <div>
            <span class="hero-badge">About ${esc(s.companyName)}</span>
            <h1 style="margin:0 0 12px;font-size:clamp(1.7rem,2.8vw,2.4rem);font-weight:800;">${esc(s.tagline)}</h1>
            <p style="margin:0 0 18px;font-size:0.97rem;color:#cbd5e1;line-height:1.68;">${esc(s.aboutSummary)}</p>
            <div style="display:flex;flex-wrap:wrap;gap:12px;">
              <button type="button" class="btn btn-primary" id="about-apply-btn">Start Your Application →</button>
              <a class="btn btn-secondary" style="background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.22);color:#fff;" href="${safeHrefAttr(`mailto:${s.officialEmail}`, true)}">Official Contact: ${esc(s.officialEmail)}</a>
            </div>
          </div>
          <div class="hero-banner-frame"><img src="/api/brand-assets/banner" alt="M-Square Devs Official Banner" /></div>
        </div>
      </div>

      <div class="container-fluid">
        <div class="about-mv-grid">
          <div class="mv-card"><h3>🎯 Our Mission</h3><p>${esc(s.aboutMission)}</p></div>
          <div class="mv-card"><h3>🚀 Our Vision</h3><p>${esc(s.aboutVision)}</p></div>
          <div class="mv-card"><h3>📬 Official Contact</h3><p>For partnerships, official recruitment inquiries, and university collaborations:</p><p style="margin-top:8px;"><a href="${safeHrefAttr(`mailto:${s.officialEmail}`, true)}" style="font-weight:800;font-size:0.95rem;">${esc(s.officialEmail)}</a></p><p style="margin-top:6px;font-size:0.78rem;color:#64748b;">Location: ${esc(s.location)}</p></div>
        </div>

        <div id="published-about-content"></div>

        <div class="dash-header" style="margin-top:10px;">
          <div><h1>Internship Role Specifications</h1><p>Click any role card to inspect requirements, responsibilities, deadlines, and learning outcomes.</p></div>
        </div>
        <div class="role-spec-grid">
          ${state.roles.map((r) => `
            <article class="role-spec-card" data-open-role="${esc(r.id)}" tabindex="0" role="button">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div class="role-icon">${ROLE_ICONS[r.id] || ''}</div>
                <span class="badge ${r.open ? 'badge-open' : 'badge-closed'}">${esc(r.effectiveStatus || (r.open ? 'open' : 'closed'))}</span>
              </div>
              <h3>${esc(r.title)}</h3>
              <p>${esc(r.shortDesc)}</p>
              <div class="tool-tags">${(r.tools || []).slice(0, 4).map((t) => `<span class="tool-tag">${esc(t)}</span>`).join('')}</div>
              <div style="display:flex;justify-content:space-between;align-items:center;padding-top:6px;border-top:1px solid #f1f5f9;">
                <span style="font-size:0.78rem;font-weight:700;color:#4f46e5;">${r.closeAt ? `Closes ${esc(new Date(r.closeAt).toLocaleDateString())}` : `Section ${esc(r.sectionCode)}`}</span>
                <span style="font-size:0.83rem;font-weight:700;color:#2563eb;">View Full Details →</span>
              </div>
            </article>`).join('')}
        </div>
      </div>`;

    const renderLeader = (leader) => {
      const photoSlot = leader.slot === 'chairman' ? 'chairman' : 'viceChairman';
      const initials = String(leader.name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
      const highlights = photoSlot === 'chairman'
        ? ['right opportunity', 'thoughtful collaboration']
        : ['clear communication', 'learn from feedback'];
      const message = renderLeadershipMessage(leader.message, highlights);
      return `<article class="leadership-card ${photoSlot === 'chairman' ? 'leadership-card-chair' : 'leadership-card-md'}">
        <img class="leadership-mark" src="/api/brand-assets/logo" alt="" aria-hidden="true" />
        <div class="leadership-profile"><div class="leadership-photo-frame">
          <img class="leadership-photo" src="/api/brand-assets/${photoSlot}" alt="Portrait of ${esc(leader.name)}" />
          <span class="leadership-avatar" aria-hidden="true">${esc(initials)}</span>
        </div><h3>${esc(leader.name)}</h3><p>${esc(leader.designation)}</p></div>
        ${message ? `<div class="leadership-message"><div class="leadership-quote-mark" aria-hidden="true">“</div><blockquote>${message}</blockquote></div>` : ''}
      </article>`;
    };
    const content = container.querySelector('#published-about-content');
    api('/api/public/about').then((about) => {
      if (!content.isConnected) return;
      const sections = [];
      if (about.leadership?.length) {
        const leadershipOrder = { chairman: 0, viceChairman: 1 };
        sections.push(`<section class="leadership-section" aria-labelledby="leadership-title">
          <div class="leadership-heading"><img class="leadership-section-logo" src="/api/brand-assets/logo" alt="M-Square Devs logo" />
            <span class="leadership-eyebrow">A note from our leadership</span><h2 id="leadership-title">Building the next generation, together.</h2>
            <p>Our leadership team shares a commitment to practical learning, thoughtful collaboration, and meaningful growth.</p></div>
          <div class="leadership-grid">${about.leadership.slice().sort((a, b) => leadershipOrder[a.slot] - leadershipOrder[b.slot]).map(renderLeader).join('')}</div>
        </section>`);
      }
      if (about.departments?.length) {
        sections.push(`<section class="about-content-section" aria-labelledby="about-departments-title"><header class="about-content-heading"><span class="leadership-eyebrow">Our people</span><h2 id="about-departments-title">Department Members</h2></header>
          <div class="about-department-grid">${about.departments.map((department) => `<article class="about-department-card">
            ${department.icon ? `<span class="about-department-icon" aria-hidden="true">${esc(department.icon)}</span>` : ''}
            <h3>${esc(department.name)}</h3>${department.description ? `<p>${esc(department.description)}</p>` : ''}
            ${department.members?.length ? `<div class="about-member-grid">${department.members.map((member) => `<article class="about-person-card">
              ${member.imageUrl ? `<img src="${safeHrefAttr(member.imageUrl)}" alt="Portrait of ${esc(member.name)}" />` : ''}
              <h4>${esc(member.name)}</h4><strong>${esc(member.designation)}</strong>${member.bio ? `<p>${esc(member.bio)}</p>` : ''}
              ${member.skills?.length ? `<div class="tool-tags">${member.skills.map((skill) => `<span class="tool-tag">${esc(skill)}</span>`).join('')}</div>` : ''}
              ${member.profileUrl ? `<a href="${safeHrefAttr(member.profileUrl)}" target="_blank" rel="noopener noreferrer">Profile</a>` : ''}
            </article>`).join('')}</div>` : ''}
          </article>`).join('')}</div></section>`);
      }
      if (about.reviews?.length) {
        sections.push(`<section class="about-content-section" aria-labelledby="about-reviews-title"><header class="about-content-heading"><span class="leadership-eyebrow">Community feedback</span><h2 id="about-reviews-title">Customer Reviews</h2></header>
          <div class="about-review-grid">${about.reviews.map((review) => `<article class="about-review-card">
            ${review.rating ? `<div class="about-review-rating" aria-label="${review.rating} out of 5 stars">${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}</div>` : ''}
            <blockquote>${esc(review.text)}</blockquote><div class="about-review-person">
              ${review.imageUrl ? `<img src="${safeHrefAttr(review.imageUrl)}" alt="" />` : ''}
              <div><strong>${esc(review.name)}</strong>${review.designation || review.organization ? `<span>${esc([review.designation, review.organization].filter(Boolean).join(' · '))}</span>` : ''}</div>
            </div></article>`).join('')}</div></section>`);
      }
      if (about.interviewBoard?.length) {
        sections.push(`<section class="about-content-section" aria-labelledby="about-interview-title"><header class="about-content-heading"><span class="leadership-eyebrow">Recruitment team</span><h2 id="about-interview-title">Interview Board</h2></header>
          <div class="about-member-grid about-interview-grid">${about.interviewBoard.map((member) => `<article class="about-person-card">
            ${member.imageUrl ? `<img src="${safeHrefAttr(member.imageUrl)}" alt="Portrait of ${esc(member.name)}" />` : ''}
            <h3>${esc(member.name)}</h3><strong>${esc(member.designation)}</strong>${member.department ? `<span>${esc(member.department)}</span>` : ''}
            ${member.bio ? `<p>${esc(member.bio)}</p>` : ''}${member.experience ? `<p>${esc(member.experience)}</p>` : ''}
            ${member.profileUrl ? `<a href="${safeHrefAttr(member.profileUrl)}" target="_blank" rel="noopener noreferrer">Profile</a>` : ''}
          </article>`).join('')}</div></section>`);
      }
      content.innerHTML = sections.join('');
      content.querySelectorAll('.leadership-photo').forEach((img) => {
        img.addEventListener('error', () => { img.hidden = true; }, { once: true });
        img.addEventListener('load', () => {
          img.hidden = false;
          if (img.nextElementSibling) img.nextElementSibling.hidden = true;
        }, { once: true });
      });
    }).catch((err) => showToast(`Could not load About content: ${err.message}`));

    document.getElementById('about-apply-btn').addEventListener('click', () => navigate('apply'));
    container.querySelectorAll('[data-open-role]').forEach((card) => {
      card.addEventListener('click', () => openRoleSpecModal(card.dataset.openRole));
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRoleSpecModal(card.dataset.openRole); } });
    });
  }

  function openRoleSpecModal(roleId) {
    const r = state.roles.find((x) => x.id === roleId);
    if (!r) return;
    const s = state.settings;
    const ul = (items) => `<ul style="margin:6px 0 14px;padding-left:20px;font-size:0.9rem;color:#334155;">${(items || []).map((x) => `<li style="margin-bottom:5px;">${esc(x)}</li>`).join('')}</ul>`;
    openModal(
      r.title,
      `Section ${r.sectionCode} • Form v${r.activeFormVersion || 1} • ${s.recruitmentType} • ${s.internshipDuration} • UNPAID`,
      `
        <p style="margin-top:0;font-size:0.94rem;color:#1e293b;">${esc(r.overview)}</p>
        <div class="callout callout-info"><strong>Note:</strong> ${esc(s.unpaidNotice)}</div>
        ${r.openAt || r.closeAt ? `<p style="font-size:0.84rem;color:#475569;">${r.openAt ? `<strong>Opens:</strong> ${esc(new Date(r.openAt).toLocaleString())} ` : ''}${r.closeAt ? `<strong>Deadline:</strong> ${esc(new Date(r.closeAt).toLocaleString())}` : ''}</p>` : ''}
        <h4 style="margin:12px 0 4px;color:#091530;">Key Requirements</h4>${ul(r.requirements)}
        <h4 style="margin:12px 0 4px;color:#091530;">Preferred Skills</h4>${ul(r.preferredSkills)}
        <h4 style="margin:12px 0 4px;color:#091530;">Core Responsibilities</h4>${ul(r.responsibilities)}
        <h4 style="margin:12px 0 6px;color:#091530;">Tools &amp; Technologies</h4><div class="tool-tags" style="margin-bottom:14px;">${(r.tools || []).map((t) => `<span class="tool-tag">${esc(t)}</span>`).join('')}</div>
        <h4 style="margin:12px 0 4px;color:#091530;">Learning Outcomes</h4>${ul(r.outcomes)}
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px;padding-top:14px;border-top:1px solid #e2e8f0;">
          <button type="button" class="btn btn-secondary" id="modal-close-role">Close</button>
          ${r.open && s.applicationsOpen ? `<button type="button" class="btn btn-primary" id="modal-apply-role">Apply for ${esc(r.title)} →</button>` : `<span class="badge badge-closed">Currently ${esc(r.effectiveStatus || 'closed')}</span>`}
        </div>`
    );
    document.getElementById('modal-close-role')?.addEventListener('click', closeModal);
    document.getElementById('modal-apply-role')?.addEventListener('click', async () => {
      closeModal();
      state.roleId = r.id;
      try { await ensureRoleFormLoaded(r.id); } catch {}
      saveDraft();
      navigate('apply');
    });
  }

  // ---------------------------------------------------------------------------
  // VIEW 3: Auth (Login, Register, 5-Min OTP, Password Reset, MFA Verification)
  // ---------------------------------------------------------------------------
  function renderAuthView() {
    const container = document.getElementById('view-auth');
    const s = state.settings;
    let cardHtml = '';

    if (state.authTab === 'mfa' && state.user) {
      if (!state.user.mfaEnabled) {
        cardHtml = `
          <h2 style="margin:0 0 6px;color:#091530;">Set up required MFA</h2>
          <p style="margin:0 0 14px;font-size:0.88rem;color:#475569;">Multi-factor authentication is required for this privileged account. Set up an authenticator before continuing.</p>
          <div class="callout callout-error" id="auth-err" hidden></div>
          ${state.mfaSetupData
            ? `<p style="font-size:0.84rem;">Add this key to your authenticator app:</p>
              <code style="display:block;padding:8px;background:#f1f5f9;border-radius:8px;word-break:break-all;">${esc(state.mfaSetupData.secretBase32)}</code>
              <p style="font-size:0.78rem;margin:10px 0 4px;"><strong>Save these backup codes securely:</strong></p>
              <code style="display:block;padding:8px;background:#fffbeb;border-radius:8px;font-size:0.78rem;">${esc(state.mfaSetupData.backupCodes.join('  '))}</code>
              <form id="mfa-enable-form" style="display:flex;gap:8px;margin-top:12px;">
                <input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" aria-label="Authenticator code" placeholder="6-digit code" required />
                <button type="submit" class="btn btn-primary btn-sm">Enable MFA</button>
              </form>`
            : `<button type="button" class="btn btn-primary" id="btn-mfa-start">Set Up Authenticator</button>`}
          <button type="button" class="btn btn-secondary btn-sm" id="btn-mfa-logout" style="margin-top:12px;">Sign Out</button>`;
      } else {
        cardHtml = `
          <h2 style="margin:0 0 6px;color:#091530;">Two-Factor Verification</h2>
          <p style="margin:0 0 14px;font-size:0.88rem;color:#475569;">Enter the 6-digit code from your authenticator app (or a one-time backup code).</p>
          <div class="callout callout-error" id="auth-err" hidden></div>
          <form id="mfa-verify-form" style="display:flex;flex-direction:column;gap:14px;">
            <div class="field-group"><label class="field-label">Authenticator / Backup Code</label><input class="input" name="code" autocomplete="one-time-code" placeholder="123456 or XXXXX-XXXXX" required /></div>
            <button type="submit" class="btn btn-primary" style="width:100%;">Verify &amp; Continue</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-mfa-logout">Sign Out</button>
          </form>`;
      }
    } else if (state.authTab === 'verify' && state.user) {
      cardHtml = `
        <h2 style="margin:0 0 6px;color:#091530;">Verify Your Email</h2>
        <p style="margin:0 0 14px;font-size:0.88rem;color:#475569;">Hi <strong>${esc(state.user.firstName)}</strong>, enter the <strong>6-digit code</strong> sent to <strong>${esc(state.user.email)}</strong>. Code expires in <strong>5 minutes</strong>.</p>
        <form id="otp-form">
          <div class="otp-inputs">${[0, 1, 2, 3, 4, 5].map((i) => `<input type="text" inputmode="numeric" maxlength="1" class="otp-digit" data-otp-idx="${i}" aria-label="Digit ${i + 1}" />`).join('')}</div>
          <div class="callout callout-error" id="auth-err" hidden></div>
          <button type="submit" class="btn btn-primary" style="width:100%;">Verify Email &amp; Continue</button>
        </form>
        <div style="display:flex;justify-content:space-between;margin-top:14px;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-resend-otp">Resend Code</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-otp-logout">Switch Account</button>
        </div>`;
    } else if (state.authTab === 'forgot') {
      cardHtml = `
        <h2 style="margin:0 0 6px;color:#091530;">Reset Password</h2>
        <p style="margin:0 0 16px;font-size:0.86rem;color:#64748b;">Enter your verified email to receive a 6-digit password reset code.</p>
        <div class="callout callout-error" id="auth-err" hidden></div>
        <form id="forgot-form" style="display:flex;flex-direction:column;gap:14px;">
          <div class="field-group"><label class="field-label">Email Address</label><input class="input" name="email" type="email" required value="${esc(state.resetEmail)}" /></div>
          <button type="submit" class="btn btn-primary" style="width:100%;">Send Reset Code</button>
          <button type="button" class="btn btn-secondary btn-sm" data-auth-tab="login">← Back to Sign In</button>
        </form>`;
    } else if (state.authTab === 'reset') {
      cardHtml = `
        <h2 style="margin:0 0 6px;color:#091530;">Set New Password</h2>
        <p style="margin:0 0 14px;font-size:0.86rem;color:#64748b;">Enter the 6-digit code sent to <strong>${esc(state.resetEmail)}</strong> and choose a strong password.</p>
        <div class="callout callout-error" id="auth-err" hidden></div>
        <form id="reset-form" style="display:flex;flex-direction:column;gap:14px;">
          <input type="hidden" name="email" value="${esc(state.resetEmail)}" />
          <div class="field-group"><label class="field-label">6-Digit Code</label><input class="input" name="code" maxlength="6" placeholder="123456" required /></div>
          <div class="field-group"><label class="field-label">New Password</label><input class="input" name="newPassword" type="password" placeholder="Min 8 chars, upper/lower/number/symbol" required /></div>
          <button type="submit" class="btn btn-primary" style="width:100%;">Reset Password</button>
          <button type="button" class="btn btn-secondary btn-sm" data-auth-tab="login">← Back to Sign In</button>
        </form>`;
    } else {
      const isReg = state.authTab === 'register';
      cardHtml = `
        <div class="auth-tabs">
          <button type="button" class="auth-tab ${!isReg ? 'active' : ''}" data-auth-tab="login">Sign In</button>
          <button type="button" class="auth-tab ${isReg ? 'active' : ''}" data-auth-tab="register">Create Account</button>
        </div>
        <h2 style="margin:0 0 6px;color:#091530;">${isReg ? 'Create Applicant Account' : 'Welcome Back'}</h2>
        <p style="margin:0 0 18px;font-size:0.86rem;color:#64748b;">${isReg ? 'Use a strong password (8+ characters with uppercase, lowercase, number, and symbol).' : 'Sign in to continue your application or access your authorized dashboard.'}</p>
        <div class="callout callout-error" id="auth-err" hidden></div>
        <form id="auth-form" style="display:flex;flex-direction:column;gap:14px;">
          ${isReg ? `<div class="field-group"><label class="field-label">Full Name <span class="req">*</span></label><input class="input" name="name" placeholder="Enter your full name" autocomplete="name" required /></div>` : ''}
          <div class="field-group"><label class="field-label">Email Address <span class="req">*</span></label><input class="input" name="email" type="email" placeholder="${isReg ? 'Enter your email address' : 'you@example.com'}" autocomplete="email" required /></div>
          <div class="field-group"><label class="field-label">Password <span class="req">*</span></label>${isReg
            ? `<div class="password-input-wrap"><input class="input" id="auth-password" name="password" type="password" placeholder="Enter your password" autocomplete="new-password" minlength="8" required /><button class="password-visibility-toggle" type="button" data-toggle-password aria-label="Show password" aria-pressed="false">Show</button></div>`
            : `<input class="input" name="password" type="password" placeholder="Enter your password" autocomplete="current-password" required />`}</div>
          <button type="submit" class="btn btn-primary" style="width:100%;margin-top:4px;">${isReg ? 'Register &amp; Send 6-Digit Code' : 'Sign In'}</button>
        </form>
        ${!isReg ? `<div style="text-align:center;margin-top:12px;"><button type="button" class="btn btn-secondary btn-sm" data-auth-tab="forgot">Forgot Password?</button></div>` : ''}`;
    }

    container.innerHTML = `
      <div class="auth-split">
        <div class="auth-brand-pane">
          <img src="/api/brand-assets/logo" alt="M-Square Devs Logo" />
          <h1 style="margin:0;font-size:clamp(1.7rem,2.6vw,2.3rem);line-height:1.2;">${esc(s.companyName)}<br /><span style="color:#22d3ee;">${esc(s.recruitmentTitle)}</span></h1>
          <p style="margin:0;color:#cbd5e1;font-size:0.96rem;max-width:460px;">${esc(s.tagline)}</p>
          <ul style="margin:8px 0 0;padding-left:18px;color:#cbd5e1;font-size:0.88rem;line-height:1.8;">
            <li>Argon2id password security &amp; 5-minute single-use OTP verification</li>
            <li>Optional TOTP Multi-Factor Authentication for HR &amp; Admin</li>
            <li>Versioned dynamic applications &amp; protected CV downloads</li>
            <li>Recruitment-scoped HR Dashboard &amp; Super Admin Panel</li>
          </ul>
        </div>
        <div class="auth-form-pane"><div class="auth-card">${cardHtml}</div></div>
      </div>`;

    container.querySelectorAll('[data-auth-tab]').forEach((b) => b.addEventListener('click', () => { state.authTab = b.dataset.authTab; renderAuthView(); }));

    container.querySelector('[data-toggle-password]')?.addEventListener('click', (event) => {
      const button = event.currentTarget;
      const passwordInput = container.querySelector('#auth-password');
      const isVisible = passwordInput.type === 'text';
      passwordInput.type = isVisible ? 'password' : 'text';
      button.textContent = isVisible ? 'Show' : 'Hide';
      button.setAttribute('aria-label', isVisible ? 'Show password' : 'Hide password');
      button.setAttribute('aria-pressed', String(!isVisible));
    });

    document.getElementById('auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('auth-err');
      errEl.hidden = true;
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        if (state.authTab === 'register') {
          const res = await api('/api/auth/register', { method: 'POST', body });
          state.user = res.user; state.authTab = 'verify'; prefillFromUser(); syncShell(); renderAuthView(); showToast(res.message);
        } else {
          const res = await api('/api/auth/login', { method: 'POST', body });
          state.mfaRequiredForPrivileged = Boolean(res.mfaRequiredForPrivileged);
          state.user = res.user; state.mfaVerified = !res.mfaRequired; prefillFromUser();
          if (res.mfaRequired) {
            state.authTab = 'mfa';
            state.mfaSetupData = null;
            renderAuthView();
            showToast(res.mfaSetupRequired ? 'Set up MFA to continue to the privileged dashboard.' : 'Please enter your MFA code.');
          }
          else if (res.needsVerification) { state.authTab = 'verify'; renderAuthView(); showToast('Please verify your email.'); }
          else { showToast(`Welcome back, ${state.user.firstName}!`); navigate(state.user.role === 'admin' ? 'admin' : state.user.role === 'hr' ? 'hr' : 'apply'); }
        }
      } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
    });

    document.getElementById('mfa-verify-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('auth-err');
      errEl.hidden = true;
      try {
        const res = await api('/api/auth/mfa/verify', { method: 'POST', body: { code: e.target.code.value } });
        state.mfaVerified = true; state.user = res.user;
        showToast('MFA verified!');
        navigate(state.user.role === 'admin' ? 'admin' : state.user.role === 'hr' ? 'hr' : 'apply');
      } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
    });
    document.getElementById('btn-mfa-logout')?.addEventListener('click', handleLogout);
    document.getElementById('btn-mfa-start')?.addEventListener('click', async () => {
      try {
        state.mfaSetupData = await api('/api/auth/mfa/setup', { method: 'POST' });
        renderAuthView();
      } catch (err) {
        const errEl = document.getElementById('auth-err');
        if (errEl) { errEl.textContent = err.message; errEl.hidden = false; }
      }
    });
    document.getElementById('mfa-enable-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('auth-err');
      if (errEl) errEl.hidden = true;
      try {
        const res = await api('/api/auth/mfa/enable', { method: 'POST', body: { code: e.target.code.value } });
        state.user.mfaEnabled = true;
        state.mfaVerified = true;
        state.mfaSetupData = null;
        showToast(res.message);
        navigate(state.user.role === 'admin' ? 'admin' : 'hr');
      } catch (err) {
        if (errEl) { errEl.textContent = err.message; errEl.hidden = false; }
      }
    });

    document.getElementById('forgot-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      state.resetEmail = e.target.email.value.trim();
      const res = await api('/api/auth/forgot-password', { method: 'POST', body: { email: state.resetEmail } });
      showToast(res.message);
      state.authTab = 'reset';
      renderAuthView();
    });

    document.getElementById('reset-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('auth-err');
      errEl.hidden = true;
      try {
        const res = await api('/api/auth/reset-password', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
        showToast(res.message);
        state.authTab = 'login';
        renderAuthView();
      } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
    });

    const otpForm = document.getElementById('otp-form');
    if (otpForm) {
      const inputs = Array.from(otpForm.querySelectorAll('.otp-digit'));
      inputs[0]?.focus();
      inputs.forEach((inp, i) => {
        inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 1); if (inp.value && inputs[i + 1]) inputs[i + 1].focus(); });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !inp.value && inputs[i - 1]) inputs[i - 1].focus(); });
      });
      otpForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('auth-err'); errEl.hidden = true;
        try {
          const res = await api('/api/auth/verify-otp', { method: 'POST', body: { code: inputs.map((x) => x.value).join('') } });
          state.user = res.user; prefillFromUser(); showToast(res.message); navigate('apply');
        } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
      });
      document.getElementById('btn-resend-otp')?.addEventListener('click', async () => {
        try { const res = await api('/api/auth/resend-otp', { method: 'POST' }); showToast(res.message); }
        catch (err) { showToast(err.message); }
      });
      document.getElementById('btn-otp-logout')?.addEventListener('click', handleLogout);
    }
  }

  // ---------------------------------------------------------------------------
  // VIEW 4: My Applications
  // ---------------------------------------------------------------------------
  async function renderMyApplicationsView() {
    const container = document.getElementById('view-my');
    if (!state.user?.verified) {
      container.innerHTML = `<div class="container-fluid"><div class="callout callout-warn">Please verify your email address first to view your applications. <button type="button" class="btn btn-primary btn-sm" id="my-verify-btn">Verify Now</button></div></div>`;
      document.getElementById('my-verify-btn')?.addEventListener('click', () => { state.authTab = 'verify'; navigate('auth'); });
      return;
    }
    container.innerHTML = `<div class="container-fluid"><div class="empty-state">Loading your applications...</div></div>`;
    try {
      const { applications } = await api('/api/applications/mine');
      container.innerHTML = `
        <div class="container-fluid">
          <div class="dash-header">
            <div><h1>My Applications</h1><p>Welcome, ${esc(state.user.firstName)}. Track your internship submissions and review status.</p></div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-secondary btn-sm" id="my-logout-all">Sign Out All Devices</button>
              <button type="button" class="btn btn-primary" id="my-apply-new">+ New Application</button>
            </div>
          </div>
          ${applications.length
            ? `<div class="table-card"><table class="data-table"><thead><tr><th>Ref ID</th><th>Position</th><th>Academic Info</th><th>CV</th><th>Photo</th><th>Status</th><th>Submitted</th></tr></thead><tbody>${applications.map((a) => `<tr><td><strong>${esc(a.refId)}</strong></td><td><strong>${esc(a.positionTitle)}</strong> <span class="badge badge-indigo">v${esc(a.formVersion || 1)}</span></td><td>${esc(a.academicSystem === 'tri' ? 'Tri' : 'Dual')} • ${esc(a.studyYear)} ${esc(a.semester)}</td><td><a href="/api/applications/${encodeURIComponent(a.refId)}/cv" rel="noopener">Download PDF</a></td><td>${a.hasApplicantPhoto ? `<a href="/api/applications/${encodeURIComponent(a.refId)}/photo" target="_blank" rel="noopener">View photo</a>` : '—'}</td><td><span class="badge ${statusBadge(a.status)}">${esc(a.status)}</span></td><td>${esc(new Date(a.submittedAt).toLocaleDateString())}</td></tr>`).join('')}</tbody></table></div>`
            : `<div class="card"><div class="empty-state">You have not submitted any application yet.</div></div>`}
        </div>`;
      document.getElementById('my-apply-new').addEventListener('click', () => { resetDraft(); navigate('apply'); });
      document.getElementById('my-logout-all').addEventListener('click', async () => {
        await api('/api/auth/logout-all', { method: 'POST' });
        state.user = null;
        showToast('Signed out from all devices.');
        navigate('apply');
      });
    } catch (err) {
      container.innerHTML = `<div class="container-fluid"><div class="callout callout-error">${esc(err.message)}</div></div>`;
    }
  }

  function statusBadge(st) {
    return ({ New: 'badge-blue', Shortlisted: 'badge-indigo', Interview: 'badge-cyan', Selected: 'badge-open', Rejected: 'badge-closed' }[st] || 'badge-slate');
  }

  // ---------------------------------------------------------------------------
  // VIEW 5: HR Dashboard (Scoped to Assigned Recruitments + Pagination + Notes + Interviews)
  // ---------------------------------------------------------------------------
  async function renderHrView() {
    const container = document.getElementById('view-hr');
    const f = state.hrFilters;
    const qs = new URLSearchParams({ page: String(f.page || 1), limit: '15' });
    if (f.search) qs.set('search', f.search);
    if (f.role) qs.set('role', f.role);
    if (f.status) qs.set('status', f.status);
    if (f.academicSystem) qs.set('academicSystem', f.academicSystem);
    if (f.minScore !== '') qs.set('minScore', f.minScore);
    if (f.maxScore !== '') qs.set('maxScore', f.maxScore);

    try {
      const data = await api(`/api/hr/applications?${qs}`);
      const c = data.counts;
      const p = data.pagination;
      const exportUrl = `/api/hr/export.csv${f.role ? `?role=${encodeURIComponent(f.role)}` : ''}`;

      container.innerHTML = `
        <div class="container-fluid">
          <div class="dash-header">
            <div>
              <h1>HR Recruitment Dashboard</h1>
              <p>${state.user.role === 'admin' ? 'Full Access (Super Admin)' : `Assigned Roles: ${data.roles.map((r) => esc(r.title)).join(', ') || 'None assigned yet'}`}</p>
            </div>
            <a class="btn btn-primary" href="${esc(exportUrl)}">Export Authorized CSV</a>
          </div>
          ${data.roles.length === 0 ? `<div class="callout callout-warn">No recruitment roles are assigned to your HR account yet. Ask an Administrator to assign positions in Admin Panel → Users &amp; Access.</div>` : ''}
          <div class="kpi-grid">
            <div class="kpi-card highlight"><span class="kpi-label">Scoped Total</span><div class="kpi-value">${c.total}</div></div>
            <div class="kpi-card"><span class="kpi-label">New</span><div class="kpi-value">${c.byStatus.New || 0}</div></div>
            <div class="kpi-card"><span class="kpi-label">Shortlisted</span><div class="kpi-value">${c.byStatus.Shortlisted || 0}</div></div>
            <div class="kpi-card"><span class="kpi-label">Interview</span><div class="kpi-value">${c.byStatus.Interview || 0}</div></div>
            <div class="kpi-card"><span class="kpi-label">Selected</span><div class="kpi-value">${c.byStatus.Selected || 0}</div></div>
            <div class="kpi-card"><span class="kpi-label">Rejected</span><div class="kpi-value">${c.byStatus.Rejected || 0}</div></div>
          </div>

          <div class="toolbar">
            <div class="toolbar-left">
              <input type="text" class="input" id="hr-q" placeholder="Search name, email, ref..." value="${esc(f.search)}" />
              <select class="select" id="hr-role"><option value="">All Assigned Roles</option>${data.roles.map((r) => `<option value="${esc(r.id)}" ${f.role === r.id ? 'selected' : ''}>${esc(r.title)} (${c.byRole[r.id] || 0})</option>`).join('')}</select>
              <select class="select" id="hr-status"><option value="">All Statuses</option>${['New', 'Shortlisted', 'Interview', 'Selected', 'Rejected'].map((st) => `<option value="${st}" ${f.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select>
              <select class="select" id="hr-acad" style="max-width:140px;"><option value="">Dual / Tri</option><option value="dual" ${f.academicSystem === 'dual' ? 'selected' : ''}>Dual (1–8)</option><option value="tri" ${f.academicSystem === 'tri' ? 'selected' : ''}>Tri (1–12)</option></select>
              <input type="number" class="input" id="hr-min-score" placeholder="Min Score" min="0" max="10" style="max-width:110px;" value="${esc(f.minScore)}" />
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="hr-refresh">Refresh</button>
          </div>

          <div class="table-card">
            ${data.applications.length
              ? `<table class="data-table"><thead><tr><th>Ref / Date</th><th>Applicant</th><th>Role</th><th>University / System</th><th>Score</th><th>Status</th><th>Actions</th></tr></thead><tbody>${data.applications.map((a) => `<tr><td><strong>${esc(a.refId)}</strong><br /><small style="color:#64748b;">${esc(new Date(a.submittedAt).toLocaleDateString())}</small></td><td><strong>${esc(a.fullName)}</strong><br /><small style="color:#64748b;">${esc(a.email)}</small></td><td><span class="badge badge-blue">${esc(a.positionTitle)}</span> <span class="badge badge-indigo">v${esc(a.formVersion || 1)}</span></td><td>${esc(a.university)}<br /><small style="color:#64748b;">${esc(a.academicSystem === 'tri' ? 'Tri' : 'Dual')} • ${esc(a.studyYear)} ${esc(a.semester)}</small></td><td><strong>${a.score !== null && a.score !== undefined ? `${esc(a.score)}/10` : '—'}</strong></td><td><span class="badge ${statusBadge(a.status)}">${esc(a.status)}</span></td><td style="white-space:nowrap;"><button type="button" class="btn btn-secondary btn-sm" data-review-ref="${esc(a.refId)}">Review</button>${state.user.role === 'admin' ? ` <button type="button" class="btn btn-danger btn-sm" data-del-app="${esc(a.refId)}">Delete</button>` : ''}</td></tr>`).join('')}</tbody></table>`
              : `<div class="empty-state">No applications match your filters.</div>`}
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:0.84rem;color:#475569;">
            <span>Showing page <strong>${p.page}</strong> of <strong>${p.totalPages}</strong> (${p.total} matching)</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-secondary btn-sm" id="hr-prev-pg" ${p.page <= 1 ? 'disabled' : ''}>← Prev</button>
              <button type="button" class="btn btn-secondary btn-sm" id="hr-next-pg" ${p.page >= p.totalPages ? 'disabled' : ''}>Next →</button>
            </div>
          </div>
        </div>`;

      document.getElementById('hr-q')?.addEventListener('change', (e) => { f.search = e.target.value; f.page = 1; renderHrView(); });
      document.getElementById('hr-role')?.addEventListener('change', (e) => { f.role = e.target.value; f.page = 1; renderHrView(); });
      document.getElementById('hr-status')?.addEventListener('change', (e) => { f.status = e.target.value; f.page = 1; renderHrView(); });
      document.getElementById('hr-acad')?.addEventListener('change', (e) => { f.academicSystem = e.target.value; f.page = 1; renderHrView(); });
      document.getElementById('hr-min-score')?.addEventListener('change', (e) => { f.minScore = e.target.value; f.page = 1; renderHrView(); });
      document.getElementById('hr-refresh')?.addEventListener('click', renderHrView);
      document.getElementById('hr-prev-pg')?.addEventListener('click', () => { f.page = Math.max(1, f.page - 1); renderHrView(); });
      document.getElementById('hr-next-pg')?.addEventListener('click', () => { f.page = Math.min(p.totalPages, f.page + 1); renderHrView(); });
      container.querySelectorAll('[data-review-ref]').forEach((b) =>
        b.addEventListener('click', async () => {
          try { const { application } = await api(`/api/hr/applications/${encodeURIComponent(b.dataset.reviewRef)}`); openHrReviewModal(application); }
          catch (err) { showToast(err.message); }
        })
      );
      container.querySelectorAll('[data-del-app]').forEach((b) =>
        b.addEventListener('click', async () => {
          if (!confirm('Delete this application and its uploaded PDF permanently?')) return;
          try { await api(`/api/hr/applications/${encodeURIComponent(b.dataset.delApp)}`, { method: 'DELETE' }); showToast('Application deleted'); renderHrView(); }
          catch (err) { showToast(err.message); }
        })
      );
    } catch (err) {
      container.innerHTML = `<div class="container-fluid"><div class="callout callout-error">${esc(err.message)}</div></div>`;
    }
  }

  function openHrReviewModal(a) {
    if (!a) return;
    const links = [
      safeUrl(a.linkedinUrl) ? `<a href="${safeHrefAttr(a.linkedinUrl)}" target="_blank" rel="noopener noreferrer" class="badge badge-blue">LinkedIn ↗</a>` : '',
      safeUrl(a.githubUrl) ? `<a href="${safeHrefAttr(a.githubUrl)}" target="_blank" rel="noopener noreferrer" class="badge badge-slate">GitHub ↗</a>` : '',
      safeUrl(a.portfolioUrl) ? `<a href="${safeHrefAttr(a.portfolioUrl)}" target="_blank" rel="noopener noreferrer" class="badge badge-indigo">Portfolio ↗</a>` : '',
      `<a href="/api/applications/${encodeURIComponent(a.refId)}/cv" rel="noopener" class="badge badge-cyan">Download PDF CV ↓</a>`,
      a.hasApplicantPhoto ? `<a href="/api/applications/${encodeURIComponent(a.refId)}/photo" target="_blank" rel="noopener" class="badge badge-cyan">View applicant photo ↗</a>` : '',
    ].filter(Boolean).join(' ');

    const historyHtml = (a.statusHistory || []).slice().reverse().map((h) => `<li style="font-size:0.82rem;margin-bottom:4px;"><strong>${esc(h.from || 'Start')} → ${esc(h.to)}</strong> by ${esc(h.byName)} <span style="color:#64748b;">(${esc(new Date(h.at).toLocaleString())})</span>${h.reason ? ` — ${esc(h.reason)}` : ''}</li>`).join('');
    const notesHtml = (a.internalNotes || []).slice().reverse().map((n) => `<div style="padding:8px 10px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;font-size:0.83rem;margin-bottom:6px;"><strong>${esc(n.authorName)}</strong> <span style="color:#64748b;font-size:0.74rem;">${esc(new Date(n.createdAt).toLocaleString())}</span><div>${esc(n.text)}</div></div>`).join('') || '<p class="field-help">No private internal notes yet.</p>';
    const interviewsHtml = (a.interviews || []).map((iv) => `<div style="padding:8px 10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;font-size:0.83rem;margin-bottom:6px;"><strong>${esc(new Date(iv.scheduledFor).toLocaleString())}</strong> by ${esc(iv.interviewerName)}${safeUrl(iv.meetingLink) ? ` • <a href="${safeHrefAttr(iv.meetingLink)}" target="_blank" rel="noopener noreferrer">Meeting Link ↗</a>` : ''}${iv.notes ? `<div>${esc(iv.notes)}</div>` : ''}</div>`).join('');

    openModal(
      `${a.fullName} — ${a.positionTitle}`,
      `${a.refId} • Form v${a.formVersion || 1} • ${a.email} • ${a.phone}`,
      `
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;">${links}</div>
        <div class="callout callout-info" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;align-items:end;">
          <div class="field-group"><label class="field-label">Status</label><select id="rv-status" class="select">${['New', 'Shortlisted', 'Interview', 'Selected', 'Rejected'].map((st) => `<option value="${st}" ${a.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select></div>
          <div class="field-group"><label class="field-label">Score (0–10)</label><input id="rv-score" type="number" min="0" max="10" step="0.5" class="input" value="${esc(a.score ?? '')}" /></div>
          <div class="field-group"><label class="field-label">Status Reason</label><input id="rv-reason" class="input" placeholder="Optional note for history..." /></div>
          <div class="field-group" style="grid-column:1/-1;"><label class="field-label">Review Summary</label><textarea id="rv-notes" class="textarea" style="min-height:60px;">${esc(a.reviewerNotes || '')}</textarea></div>
          <div><button type="button" class="btn btn-primary btn-sm" id="rv-save">Save Review</button></div>
        </div>

        <h4 style="margin:14px 0 6px;color:#091530;">🔒 Private HR Internal Notes (Never shown to applicant)</h4>
        ${notesHtml}
        <div style="display:flex;gap:8px;margin-bottom:14px;"><input id="rv-internal-note" class="input" placeholder="Add private note..." /><button type="button" class="btn btn-secondary btn-sm" id="rv-add-note">Add Note</button></div>

        <h4 style="margin:14px 0 6px;color:#091530;">📅 Interview Scheduling</h4>
        ${interviewsHtml}
        <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin-bottom:14px;">
          <input id="iv-time" type="datetime-local" class="input" />
          <input id="iv-link" type="url" class="input" placeholder="Meeting link (https://...)" />
          <button type="button" class="btn btn-secondary btn-sm" id="iv-schedule">Schedule</button>
        </div>

        <h4 style="margin:14px 0 6px;color:#091530;">🕒 Status History</h4>
        <ul style="padding-left:18px;margin:0 0 14px;">${historyHtml || '<li>Submitted</li>'}</ul>

        <h4 style="margin:14px 0 6px;color:#091530;">✉ Notify Applicant</h4>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px;">
          <input id="nf-subj" class="input" placeholder="Email subject..." value="Update on your M-Square Devs application (${esc(a.refId)})" />
          <textarea id="nf-msg" class="textarea" style="min-height:64px;" placeholder="Message addressed to ${esc(a.firstName)}..."></textarea>
          <button type="button" class="btn btn-secondary btn-sm" id="nf-send" style="width:fit-content;">Send Notification Email</button>
        </div>

        <h4 style="margin:14px 0 6px;color:#091530;">📋 Application Answers</h4>
        <div class="detail-grid">
          <div class="detail-cell"><small>University &amp; Department</small><div>${esc(a.university)} — ${esc(a.department)}</div></div>
          <div class="detail-cell"><small>Academic System</small><div>${esc(a.academicSystemLabel)}<br/>${esc(a.studyYear)} • ${esc(a.semester)}</div></div>
          ${Object.entries(a.answers || {}).map(([q, v]) => `<div class="detail-cell ${String(v).length > 60 ? 'full' : ''}"><small>${esc(q)}</small><div>${esc(v || '—')}</div></div>`).join('')}
          ${a.comments ? `<div class="detail-cell full"><small>Additional Comments</small><div>${esc(a.comments)}</div></div>` : ''}
        </div>`
    );

    document.getElementById('rv-save').addEventListener('click', async () => {
      try {
        await api(`/api/hr/applications/${encodeURIComponent(a.refId)}`, { method: 'PATCH', body: { status: document.getElementById('rv-status').value, score: document.getElementById('rv-score').value, statusReason: document.getElementById('rv-reason').value, reviewerNotes: document.getElementById('rv-notes').value } });
        showToast('Review saved'); closeModal(); renderHrView();
      } catch (err) { showToast(err.message); }
    });
    document.getElementById('rv-add-note').addEventListener('click', async () => {
      const text = document.getElementById('rv-internal-note').value.trim();
      if (!text) return;
      try {
        await api(`/api/hr/applications/${encodeURIComponent(a.refId)}/notes`, { method: 'POST', body: { text } });
        showToast('Private note added');
        const { application } = await api(`/api/hr/applications/${encodeURIComponent(a.refId)}`);
        openHrReviewModal(application);
      } catch (err) { showToast(err.message); }
    });
    document.getElementById('iv-schedule').addEventListener('click', async () => {
      try {
        await api(`/api/hr/applications/${encodeURIComponent(a.refId)}/interviews`, { method: 'POST', body: { scheduledFor: document.getElementById('iv-time').value, meetingLink: document.getElementById('iv-link').value, sendEmail: true } });
        showToast('Interview scheduled!');
        const { application } = await api(`/api/hr/applications/${encodeURIComponent(a.refId)}`);
        openHrReviewModal(application);
      } catch (err) { showToast(err.message); }
    });
    document.getElementById('nf-send').addEventListener('click', async () => {
      try {
        await api(`/api/hr/applications/${encodeURIComponent(a.refId)}/notify`, { method: 'POST', body: { subject: document.getElementById('nf-subj').value, message: document.getElementById('nf-msg').value } });
        showToast('Notification queued/sent!');
      } catch (err) { showToast(err.message); }
    });
  }

  // ---------------------------------------------------------------------------
  // VIEW 6: Super Admin Control Panel
  // ---------------------------------------------------------------------------
  async function renderAdminView() {
    const container = document.getElementById('view-admin');
    const tabs = [
      ['overview', 'Overview'],
      ['users', 'Users & HR Access'],
      ['roles', 'Roles & Deadlines'],
      ['builder', 'Dynamic Form Builder'],
      ['about', 'About Section'],
      ['settings', 'Site Settings'],
      ['email', 'Email / SMTP'],
      ['sessions', 'Sessions'],
      ['audit', 'Audit Logs'],
      ['security', 'Security & MFA'],
    ];

    container.innerHTML = `
      <div class="container-fluid">
        <div class="dash-header">
          <div><h1>Super Admin Control Panel</h1><p>Manage HR assignments, Dynamic Form Builder, campaigns, settings, encrypted SMTP, sessions, MFA, and audit logs.</p></div>
          <span class="badge ${state.emailConfigured ? 'badge-open' : 'badge-amber'}">Email: ${state.emailConfigured ? 'SMTP Active' : 'SMTP Setup Required'}</span>
        </div>
        ${state.user?.mustChangePassword ? `<div class="callout callout-warn"><strong>Security Reminder:</strong> Please update your bootstrap admin password in <b>Security &amp; MFA</b>.</div>` : ''}
        <div class="admin-tabs">${tabs.map(([id, lbl]) => `<button type="button" class="admin-tab ${state.adminTab === id ? 'active' : ''}" data-admin-tab="${id}">${esc(lbl)}</button>`).join('')}</div>
        <div id="admin-tab-body"><div class="empty-state">Loading...</div></div>
      </div>`;

    container.querySelectorAll('[data-admin-tab]').forEach((b) => b.addEventListener('click', () => { state.adminTab = b.dataset.adminTab; renderAdminView(); }));
    const body = document.getElementById('admin-tab-body');

    try {
      if (state.adminTab === 'overview') {
        const o = await api('/api/admin/overview');
        body.innerHTML = `
          <div class="kpi-grid">
            <div class="kpi-card highlight"><span class="kpi-label">Total Applications</span><div class="kpi-value">${o.totalApplications}</div></div>
            <div class="kpi-card"><span class="kpi-label">Pending Reviews</span><div class="kpi-value">${o.pendingReviews}</div></div>
            <div class="kpi-card"><span class="kpi-label">Shortlisted+</span><div class="kpi-value">${o.shortlisted}</div></div>
            <div class="kpi-card"><span class="kpi-label">Users (Verified)</span><div class="kpi-value">${o.totalUsers} <small style="font-size:0.9rem;color:#64748b;">(${o.verifiedUsers})</small></div></div>
            <div class="kpi-card"><span class="kpi-label">HR Staff</span><div class="kpi-value">${o.hrStaffCount}</div></div>
            <div class="kpi-card"><span class="kpi-label">Active Sessions</span><div class="kpi-value">${o.activeSessions}</div></div>
            <div class="kpi-card"><span class="kpi-label">Audit Events</span><div class="kpi-value">${o.auditCount}</div></div>
            <div class="kpi-card"><span class="kpi-label">Portal Status</span><div class="kpi-value" style="font-size:1.2rem;color:${o.applicationsOpen ? '#059669' : '#dc2626'};">${o.applicationsOpen ? 'OPEN' : 'CLOSED'}</div></div>
          </div>
          <div class="card"><div class="section-body">
            <h3 style="margin:0 0 12px;color:#091530;">Applications by Role</h3>
            <div style="display:grid;gap:10px;">${state.roles.map((r) => { const n = o.byRole[r.id] || 0; const pct = o.totalApplications ? Math.round((n / o.totalApplications) * 100) : 0; return `<div><div style="display:flex;justify-content:space-between;font-size:0.86rem;font-weight:700;margin-bottom:4px;"><span>${esc(r.title)}</span><span>${n} (${pct}%)</span></div><div class="progress-track" style="margin:0;"><div class="progress-fill" style="width:${pct}%"></div></div></div>`; }).join('')}</div>
          </div></div>`;
      } else if (state.adminTab === 'users') {
        const { users } = await api('/api/admin/users');
        body.innerHTML = `
          <div class="callout callout-info">HR accounts can <strong>only</strong> access recruitment positions explicitly assigned to them below.</div>
          <div class="field-group admin-user-search"><label class="field-label" for="admin-user-search-input">Search by name or email</label><input id="admin-user-search-input" class="input" type="search" placeholder="Type a name or email..." autocomplete="off" /></div>
          <div class="table-card"><table class="data-table"><thead><tr><th>Name / Email</th><th>Status</th><th>Role</th><th>HR Assignments</th><th>Actions</th></tr></thead><tbody data-admin-user-rows>
            ${users.map((u) => `<tr data-admin-user-row data-user-search="${esc([u.name, u.email].join(' '))}">
              <td><strong>${esc(u.name)}</strong><br /><small style="color:#64748b;">${esc(u.email)}</small></td>
              <td><span class="badge ${u.suspended ? 'badge-closed' : u.verified ? 'badge-open' : 'badge-amber'}">${u.suspended ? 'Suspended' : u.verified ? 'Verified' : 'Unverified'}</span>${u.mfaEnabled ? ' <span class="badge badge-indigo">MFA</span>' : ''}</td>
              <td><select class="select" style="padding:5px 8px;font-size:0.8rem;max-width:120px;" data-user-role="${esc(u.id)}" ${u.id === state.user.id ? 'disabled' : ''}><option value="user" ${u.role === 'user' ? 'selected' : ''}>Applicant</option><option value="hr" ${u.role === 'hr' ? 'selected' : ''}>HR Staff</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option></select></td>
              <td>${u.role === 'hr' ? state.roles.map((r) => `<label style="display:inline-flex;gap:4px;align-items:center;margin-right:8px;font-size:0.75rem;"><input type="checkbox" data-assign-uid="${esc(u.id)}" value="${esc(r.id)}" ${(u.assignedRoleIds || []).includes(r.id) ? 'checked' : ''} />${esc(r.sectionCode)}</label>`).join('') + `<button type="button" class="btn btn-primary btn-sm" data-save-assign="${esc(u.id)}" style="margin-top:4px;">Save</button>` : u.role === 'admin' ? '<span class="badge badge-indigo">All Roles</span>' : '—'}</td>
              <td style="white-space:nowrap;">
                ${u.id !== state.user.id ? `<button type="button" class="btn btn-secondary btn-sm" data-toggle-suspend="${esc(u.id)}" data-suspended="${u.suspended ? '1' : '0'}">${u.suspended ? 'Unsuspend' : 'Suspend'}</button> <button type="button" class="btn btn-danger btn-sm" data-del-uid="${esc(u.id)}">Delete</button>` : '<span class="badge badge-indigo">You</span>'}
              </td>
            </tr>`).join('')}
            <tr data-user-search-empty hidden><td colspan="5" class="field-help">No users match that name or email.</td></tr>
          </tbody></table></div>`;

        const searchInput = body.querySelector('#admin-user-search-input');
        const userRows = Array.from(body.querySelectorAll('[data-admin-user-row]'));
        const emptyRow = body.querySelector('[data-user-search-empty]');
        searchInput.addEventListener('input', () => {
          const query = searchInput.value.trim().toLowerCase();
          let visibleCount = 0;
          userRows.forEach((row) => {
            const matches = row.dataset.userSearch.toLowerCase().includes(query);
            row.hidden = !matches;
            if (matches) visibleCount += 1;
          });
          emptyRow.hidden = visibleCount > 0;
        });
        body.querySelectorAll('[data-user-role]').forEach((sel) => sel.addEventListener('change', async () => {
          try { await api(`/api/admin/users/${sel.dataset.userRole}`, { method: 'PATCH', body: { role: sel.value } }); showToast('Role updated'); renderAdminView(); }
          catch (err) { showToast(err.message); renderAdminView(); }
        }));
        body.querySelectorAll('[data-save-assign]').forEach((btn) => btn.addEventListener('click', async () => {
          const uid = btn.dataset.saveAssign;
          const roleIds = Array.from(body.querySelectorAll(`input[data-assign-uid="${uid}"]:checked`)).map((x) => x.value);
          try { await api(`/api/admin/users/${uid}/assignments`, { method: 'PUT', body: { roleIds } }); showToast('HR assignments saved!'); }
          catch (err) { showToast(err.message); }
        }));
        body.querySelectorAll('[data-toggle-suspend]').forEach((btn) => btn.addEventListener('click', async () => {
          const next = btn.dataset.suspended !== '1';
          try { await api(`/api/admin/users/${btn.dataset.toggleSuspend}`, { method: 'PATCH', body: { suspended: next } }); showToast(next ? 'Account suspended' : 'Account reactivated'); renderAdminView(); }
          catch (err) { showToast(err.message); }
        }));
        body.querySelectorAll('[data-del-uid]').forEach((b) => b.addEventListener('click', async () => {
          if (!confirm('Delete this user account?')) return;
          try { await api(`/api/admin/users/${b.dataset.delUid}`, { method: 'DELETE' }); showToast('User deleted'); renderAdminView(); }
          catch (err) { showToast(err.message); }
        }));
      } else if (state.adminTab === 'roles') {
        const { roles: adminRoles } = await api('/api/admin/roles');
        state.adminRoles = adminRoles;
        const r = adminRoles.find((x) => x.id === state.selectedAdminRoleId) || adminRoles[0];
        const lines = (arr) => (arr || []).join('\n');
        body.innerHTML = `
          <div class="admin-role-picker">
            <div class="admin-role-picker-list">${adminRoles.map((x) => `<button type="button" class="btn ${x.id === r.id ? 'btn-primary' : 'btn-secondary'} btn-sm" data-pick-role="${esc(x.id)}">${esc(x.title)}</button>`).join('')}</div>
            <button type="button" class="btn btn-primary btn-sm" id="admin-add-role">+ Add New Position</button>
          </div>
          <form class="card" id="admin-role-form">
            <div class="section-body field-grid">
              <div class="field-group"><label class="field-label">Role Title</label><input class="input" name="title" value="${esc(r.title)}" /></div>
              <div class="field-group"><label class="field-label">Campaign Status</label><select class="select" name="status">${['draft', 'scheduled', 'published', 'closed', 'archived'].map((st) => `<option value="${st}" ${(r.status || 'published') === st ? 'selected' : ''}>${st.toUpperCase()}</option>`).join('')}</select></div>
              <div class="field-group"><label class="field-label">Opening Date (Optional)</label><input class="input" type="datetime-local" name="openAt" value="${r.openAt ? esc(r.openAt.slice(0, 16)) : ''}" /></div>
              <div class="field-group"><label class="field-label">Application Deadline (Optional)</label><input class="input" type="datetime-local" name="closeAt" value="${r.closeAt ? esc(r.closeAt.slice(0, 16)) : ''}" /></div>
              <div class="field-group field-full"><label class="field-label">Short Card Summary</label><input class="input" name="shortDesc" value="${esc(r.shortDesc)}" /></div>
              <div class="field-group field-full"><label class="field-label">Full Role Overview</label><textarea class="textarea" name="overview">${esc(r.overview)}</textarea></div>
              <div class="field-group"><label class="field-label">Requirements (one per line)</label><textarea class="textarea" name="requirements">${esc(lines(r.requirements))}</textarea></div>
              <div class="field-group"><label class="field-label">Preferred Skills (one per line)</label><textarea class="textarea" name="preferredSkills">${esc(lines(r.preferredSkills))}</textarea></div>
              <div class="field-group"><label class="field-label">Responsibilities (one per line)</label><textarea class="textarea" name="responsibilities">${esc(lines(r.responsibilities))}</textarea></div>
              <div class="field-group"><label class="field-label">Learning Outcomes (one per line)</label><textarea class="textarea" name="outcomes">${esc(lines(r.outcomes))}</textarea></div>
              <div class="field-group field-full"><label class="field-label">Tools (comma separated)</label><input class="input" name="tools" value="${esc((r.tools || []).join(', '))}" /></div>
            </div>
            <div class="section-footer"><span class="field-help">Updates About Page, deadlines, and confirmation emails immediately.</span><button type="submit" class="btn btn-primary">Save Role &amp; Campaign</button></div>
          </form>`;
        body.querySelectorAll('[data-pick-role]').forEach((b) => b.addEventListener('click', () => { state.selectedAdminRoleId = b.dataset.pickRole; renderAdminView(); }));
        document.getElementById('admin-add-role').addEventListener('click', () => {
          const nextSectionCode = adminRoles.length < 26
            ? `3${String.fromCharCode(65 + adminRoles.length)}`
            : `R${adminRoles.length + 1}`;
          openModal('Add new position', 'The position starts as a draft. You will be able to add its application questions next.', `
            <form class="field-grid" id="admin-add-role-form">
              <div class="field-group"><label class="field-label">Position title</label><input class="input" name="title" maxlength="160" required placeholder="e.g. Data Analyst Intern" /></div>
              <div class="field-group"><label class="field-label">Section code</label><input class="input" name="sectionCode" maxlength="12" required value="${esc(nextSectionCode)}" /></div>
              <div class="field-group field-full"><label class="field-label">Short card summary</label><input class="input" name="shortDesc" maxlength="500" placeholder="A short overview shown on the position card" /></div>
              <div class="field-group field-full"><label class="field-label">Full role overview</label><textarea class="textarea" name="overview" maxlength="4000" placeholder="Describe the new position"></textarea></div>
              <div class="field-group field-full"><button type="submit" class="btn btn-primary">Create position &amp; add questions</button></div>
            </form>`);
          document.getElementById('admin-add-role-form').addEventListener('submit', async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const submitButton = form.querySelector('[type="submit"]');
            submitButton.disabled = true;
            const payload = Object.fromEntries(new FormData(form).entries());
            try {
              const result = await api('/api/admin/roles', { method: 'POST', body: payload });
              state.adminRoles.push(result.role);
              state.selectedAdminRoleId = result.role.id;
              state.builderRoleId = result.role.id;
              state.builderVersions = [];
              state.builderDraftFields = [];
              state.adminTab = 'builder';
              closeModal();
              showToast('Position created. Add its application questions below.');
              renderAdminView();
            } catch (err) {
              submitButton.disabled = false;
              showToast(err.message);
            }
          });
        });
        document.getElementById('admin-role-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          const sp = (v) => v.split('\n').map((x) => x.trim()).filter(Boolean);
          try {
            const res = await api(`/api/admin/roles/${encodeURIComponent(r.id)}`, {
              method: 'PUT',
              body: {
                title: f.title.value, status: f.status.value,
                openAt: f.openAt.value ? new Date(f.openAt.value).toISOString() : null,
                closeAt: f.closeAt.value ? new Date(f.closeAt.value).toISOString() : null,
                shortDesc: f.shortDesc.value, overview: f.overview.value,
                requirements: sp(f.requirements.value), preferredSkills: sp(f.preferredSkills.value),
                responsibilities: sp(f.responsibilities.value), outcomes: sp(f.outcomes.value),
                tools: f.tools.value.split(',').map((x) => x.trim()).filter(Boolean),
              },
            });
            const idx = state.roles.findIndex((x) => x.id === r.id);
            const isPubliclyListed = !['draft', 'archived'].includes(res.role.status);
            if (isPubliclyListed && idx >= 0) state.roles[idx] = res.role;
            else if (isPubliclyListed) state.roles.push(res.role);
            else if (idx >= 0) state.roles.splice(idx, 1);
            const adminIdx = state.adminRoles.findIndex((x) => x.id === r.id);
            if (adminIdx >= 0) state.adminRoles[adminIdx] = res.role;
            showToast(res.message);
          } catch (err) { showToast(err.message); }
        });
      } else if (state.adminTab === 'builder') {
        const { roles: adminRoles } = await api('/api/admin/roles');
        state.adminRoles = adminRoles;
        const roleId = adminRoles.some((role) => role.id === state.builderRoleId)
          ? state.builderRoleId
          : adminRoles[0]?.id;
        state.builderRoleId = roleId;
        const verRes = await api(`/api/forms/admin/${encodeURIComponent(roleId)}/versions`);
        state.builderVersions = verRes.versions || [];
        if (!state.builderDraftFields) {
          state.builderDraftFields = JSON.parse(JSON.stringify(state.builderVersions[0]?.fields || []));
        }

        body.innerHTML = `
          <div class="callout callout-info">
            <strong>Immutable Form Versioning:</strong> Publishing creates a brand-new version (<code>v${(state.builderVersions[0]?.version || 0) + 1}</code>). Previously submitted applications keep their exact original form snapshot and answers.
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;margin-bottom:14px;">
            <div style="display:flex;flex-wrap:wrap;gap:6px;">${adminRoles.map((r) => `<button type="button" class="btn ${r.id === roleId ? 'btn-primary' : 'btn-secondary'} btn-sm" data-fb-role="${esc(r.id)}">${esc(r.title)}</button>`).join('')}</div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-secondary btn-sm" id="fb-add-q">+ Add Question</button>
              <button type="button" class="btn btn-primary btn-sm" id="fb-publish">Publish New Version</button>
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:12px;" id="fb-fields">
            ${state.builderDraftFields.map((f, i) => `
              <div class="card" style="padding:14px;" data-fb-idx="${i}">
                <div class="field-grid-3" style="margin-bottom:8px;">
                  <input class="input" data-fb-k="id" value="${esc(f.id)}" placeholder="field_id" />
                  <select class="select" data-fb-k="type">${Object.entries(FIELD_TYPE_LABELS).map(([k, lbl]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}</select>
                  <label style="display:flex;gap:6px;align-items:center;font-size:0.84rem;font-weight:700;"><input type="checkbox" data-fb-k="required" ${f.required ? 'checked' : ''} /> Required</label>
                </div>
                <input class="input" data-fb-k="label" value="${esc(f.label)}" placeholder="Question title..." style="margin-bottom:8px;" />
                ${['dropdown', 'radio', 'checkbox'].includes(f.type) ? `<input class="input" data-fb-k="options" value="${esc((f.options || []).join(', '))}" placeholder="Options (comma separated)" style="margin-bottom:8px;" />` : ''}
                <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;">
                  <div style="display:flex;gap:6px;align-items:center;font-size:0.8rem;">
                    <span>Show if:</span>
                    <select class="select" data-fb-cond="fieldId" style="padding:4px 8px;font-size:0.78rem;max-width:150px;"><option value="">Always visible</option>${state.builderDraftFields.filter((_, j) => j !== i).map((o) => `<option value="${esc(o.id)}" ${f.showIf?.fieldId === o.id ? 'selected' : ''}>${esc(o.id)}</option>`).join('')}</select>
                    <select class="select" data-fb-cond="operator" style="padding:4px 8px;font-size:0.78rem;max-width:110px;"><option value="equals" ${f.showIf?.operator === 'equals' ? 'selected' : ''}>equals</option><option value="not_equals" ${f.showIf?.operator === 'not_equals' ? 'selected' : ''}>not equals</option><option value="contains" ${f.showIf?.operator === 'contains' ? 'selected' : ''}>contains</option><option value="not_empty" ${f.showIf?.operator === 'not_empty' ? 'selected' : ''}>not empty</option></select>
                    <input class="input" data-fb-cond="value" value="${esc(f.showIf?.value || '')}" placeholder="value" style="padding:4px 8px;font-size:0.78rem;max-width:120px;" />
                  </div>
                  <div style="display:flex;gap:4px;">
                    <button type="button" class="btn btn-secondary btn-sm" data-fb-move="up" ${i === 0 ? 'disabled' : ''}>↑</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-fb-move="down" ${i === state.builderDraftFields.length - 1 ? 'disabled' : ''}>↓</button>
                    <button type="button" class="btn btn-danger btn-sm" data-fb-del="${i}">Remove</button>
                  </div>
                </div>
              </div>`).join('')}
          </div>
          <div style="margin-top:16px;font-size:0.82rem;color:#64748b;">
            <strong>Version History:</strong> ${state.builderVersions.map((v) => `v${v.version} (${v.fields.length} Qs, ${new Date(v.createdAt).toLocaleDateString()})`).join(' • ')}
          </div>`;

        const syncCardInputs = () => {
          body.querySelectorAll('[data-fb-idx]').forEach((card) => {
            const idx = Number(card.dataset.fbIdx);
            const item = state.builderDraftFields[idx];
            if (!item) return;
            card.querySelectorAll('[data-fb-k]').forEach((inp) => {
              inp.addEventListener('change', () => {
                const k = inp.dataset.fbK;
                if (k === 'required') item.required = inp.checked;
                else if (k === 'options') item.options = inp.value.split(',').map((x) => x.trim()).filter(Boolean);
                else item[k] = inp.value.trim();
                if (k === 'type') renderAdminView();
              });
            });
            card.querySelectorAll('[data-fb-cond]').forEach((inp) => {
              inp.addEventListener('change', () => {
                const fid = card.querySelector('[data-fb-cond="fieldId"]').value;
                item.showIf = fid ? { fieldId: fid, operator: card.querySelector('[data-fb-cond="operator"]').value, value: card.querySelector('[data-fb-cond="value"]').value } : null;
              });
            });
          });
        };
        syncCardInputs();

        body.querySelectorAll('[data-fb-role]').forEach((b) => b.addEventListener('click', () => { state.builderRoleId = b.dataset.fbRole; state.builderDraftFields = null; renderAdminView(); }));
        body.querySelectorAll('[data-fb-del]').forEach((b) => b.addEventListener('click', () => { state.builderDraftFields.splice(Number(b.dataset.fbDel), 1); renderAdminView(); }));
        body.querySelectorAll('[data-fb-move]').forEach((b) => b.addEventListener('click', () => {
          const i = Number(b.closest('[data-fb-idx]').dataset.fbIdx);
          const swap = b.dataset.fbMove === 'up' ? i - 1 : i + 1;
          [state.builderDraftFields[i], state.builderDraftFields[swap]] = [state.builderDraftFields[swap], state.builderDraftFields[i]];
          renderAdminView();
        }));
        document.getElementById('fb-add-q').addEventListener('click', () => {
          state.builderDraftFields.push({ id: `q_${Date.now().toString(36)}`, type: 'short_text', label: 'New Question', required: false, fullWidth: true, options: [], showIf: null });
          renderAdminView();
        });
        document.getElementById('fb-publish').addEventListener('click', async () => {
          try {
            const res = await api(`/api/forms/admin/${encodeURIComponent(roleId)}/publish`, { method: 'POST', body: { fields: state.builderDraftFields } });
            delete state.activeFormCache[roleId];
            state.builderDraftFields = null;
            const roleObj = state.roles.find((x) => x.id === roleId);
            if (roleObj) roleObj.activeFormVersion = res.formVersion.version;
            const adminRole = state.adminRoles.find((x) => x.id === roleId);
            if (adminRole) adminRole.activeFormVersion = res.formVersion.version;
            showToast(res.message);
            renderAdminView();
          } catch (err) { showToast(err.message); }
        });
      } else if (state.adminTab === 'about') {
        const about = await api('/api/admin/about');
        const aboutTabs = [['leadership', 'Leadership'], ['departments', 'Departments'], ['reviews', 'Customer Reviews'], ['interview-board', 'Interview Board']];
        const badgeFor = (status) => `<span class="badge ${status === 'published' ? 'badge-open' : status === 'archived' ? 'badge-closed' : 'badge-amber'}">${esc(status || 'draft')}</span>`;
        const setAboutStatus = async (url, status, record = {}) => {
          await api(url, { method: 'PUT', body: { ...record, status } });
          showToast(status === 'published' ? 'Content published.' : status === 'archived' ? 'Content archived.' : 'Content unpublished.');
          renderAdminView();
        };
        const escapeValue = (value) => esc(value ?? '');
        const showAboutPreview = (kind, record, department = null) => {
          if (kind === 'leadership') {
            openModal('Leadership profile preview', record.designation, `<article class="about-person-card about-preview-card">
              <img src="/api/admin/about/leadership/${encodeURIComponent(record.slot)}/image" alt="Portrait of ${esc(record.name)}" />
              <h3>${esc(record.name)}</h3><strong>${esc(record.designation)}</strong>${record.message ? `<blockquote>${esc(record.message)}</blockquote>` : ''}
            </article>`);
            document.querySelector('.about-preview-card img')?.addEventListener('error', (event) => { event.currentTarget.hidden = true; }, { once: true });
            return;
          }
          if (kind === 'department') {
            openModal('Department preview', 'Admin-only preview · not publicly published', `<article class="about-department-card about-preview-card">
              ${record.icon ? `<span class="about-department-icon">${esc(record.icon)}</span>` : ''}<h3>${esc(record.name || 'Department name')}</h3>
              ${record.description ? `<p>${esc(record.description)}</p>` : ''}
              <div class="about-member-grid">${(record.members || []).filter((member) => member.status !== 'archived').map((member) => `<article class="about-person-card">
                ${member.image ? `<img src="/api/admin/about/images/${encodeURIComponent(member.image)}" alt="" />` : ''}<h4>${esc(member.name)}</h4><strong>${esc(member.designation)}</strong>
                ${member.bio ? `<p>${esc(member.bio)}</p>` : ''}</article>`).join('')}</div></article>`);
            return;
          }
          if (kind === 'review') {
            openModal('Customer review preview', 'Admin-only preview · not publicly published', `<article class="about-review-card about-preview-card">
              ${record.rating ? `<div class="about-review-rating">${'★'.repeat(record.rating)}${'☆'.repeat(5 - record.rating)}</div>` : ''}
              <blockquote>${esc(record.text)}</blockquote><div class="about-review-person">${record.image ? `<img src="/api/admin/about/images/${encodeURIComponent(record.image)}" alt="" />` : ''}
              <div><strong>${esc(record.name)}</strong><span>${esc([record.designation, record.organization].filter(Boolean).join(' · '))}</span></div></div></article>`);
            return;
          }
          openModal(kind === 'member' ? 'Department member preview' : 'Interview board preview', 'Admin-only preview · not publicly published', `<article class="about-person-card about-preview-card">
            ${record.image ? `<img src="/api/admin/about/images/${encodeURIComponent(record.image)}" alt="" />` : ''}<h3>${esc(record.name)}</h3><strong>${esc(record.designation)}</strong>
            ${department?.name ? `<span>${esc(department.name)}</span>` : ''}${record.department ? `<span>${esc(record.department)}</span>` : ''}
            ${record.bio ? `<p>${esc(record.bio)}</p>` : ''}${record.experience ? `<p>${esc(record.experience)}</p>` : ''}
            ${record.skills?.length ? `<div class="tool-tags">${record.skills.map((skill) => `<span class="tool-tag">${esc(skill)}</span>`).join('')}</div>` : ''}</article>`);
        };
        const recordFormHtml = (kind, record = {}, slot = '') => {
          const isMember = kind === 'member';
          const isReview = kind === 'review';
          const isInterview = kind === 'interview';
          const title = isMember ? 'Department member' : isReview ? 'Customer review' : 'Interview board member';
          return `<form class="about-record-form" data-about-record-form="${kind}" data-about-slot="${escapeValue(slot)}" data-about-id="${escapeValue(record.id)}">
            <div class="field-grid">
              <div class="field-group"><label class="field-label">Full name</label><input class="input" name="name" maxlength="160" required value="${escapeValue(record.name)}" /></div>
              <div class="field-group"><label class="field-label">Designation</label><input class="input" name="designation" maxlength="160" required value="${escapeValue(record.designation)}" /></div>
              ${isReview ? `<div class="field-group"><label class="field-label">Organization</label><input class="input" name="organization" maxlength="180" value="${escapeValue(record.organization)}" /></div>
                <div class="field-group"><label class="field-label">Rating</label><select class="select" name="rating"><option value="">No rating</option>${[1, 2, 3, 4, 5].map((rating) => `<option value="${rating}" ${Number(record.rating) === rating ? 'selected' : ''}>${rating} / 5</option>`).join('')}</select></div>
                <div class="field-group field-full"><label class="field-label">Review</label><textarea class="textarea" name="text" maxlength="2500" required>${escapeValue(record.text)}</textarea></div>` : ''}
              ${isInterview ? `<div class="field-group"><label class="field-label">Department / specialization</label><input class="input" name="department" maxlength="160" value="${escapeValue(record.department)}" /></div>
                <div class="field-group"><label class="field-label">Professional experience</label><input class="input" name="experience" maxlength="500" value="${escapeValue(record.experience)}" /></div>` : ''}
              ${!isReview ? `<div class="field-group field-full"><label class="field-label">${isMember ? 'Short biography' : 'Professional biography'}</label><textarea class="textarea" name="bio" maxlength="1600">${escapeValue(record.bio)}</textarea></div>` : ''}
              ${isMember ? `<div class="field-group field-full"><label class="field-label">Skills / expertise (comma separated)</label><input class="input" name="skills" maxlength="800" value="${escapeValue((record.skills || []).join(', '))}" /></div>` : ''}
              ${!isReview ? `<div class="field-group field-full"><label class="field-label">Profile URL</label><input class="input" name="profileUrl" type="url" maxlength="500" value="${escapeValue(record.profileUrl)}" /></div>` : ''}
              <div class="field-group"><label class="field-label">Display order</label><input class="input" name="displayOrder" type="number" min="0" max="500" value="${Number.isInteger(record.displayOrder) ? record.displayOrder : 0}" /></div>
              <div class="field-group"><label class="field-label">Publication status</label><select class="select" name="status">${['draft', 'unpublished', 'published', 'archived'].map((status) => `<option value="${status}" ${(record.status || 'draft') === status ? 'selected' : ''}>${status}</option>`).join('')}</select></div>
              <div class="field-group field-full"><label class="field-label">Photo (optional)</label><input class="input" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" data-about-image-file />
                ${record.image ? `<small class="field-help">Current image: ${escapeValue(record.image)}</small>` : '<small class="field-help">Choose a file to crop it before saving. Existing photo is kept if left blank.</small>'}
                ${record.image ? '<div class="about-image-actions"><button type="button" class="btn btn-secondary btn-sm" data-about-recrop>Recrop saved image</button><label><input type="checkbox" name="removeImage" /> Remove photo</label></div>' : ''}
                <img data-about-image-preview alt="Cropped profile preview" ${record.image ? `src="/api/admin/about/images/${encodeURIComponent(record.image)}"` : 'hidden'} />
                <input type="hidden" name="image" value="${escapeValue(record.image)}" /></div>
            </div>
            <div class="section-footer"><span></span><button type="submit" class="btn btn-primary">${record.id ? 'Save changes' : `Add ${title.toLowerCase()}`}</button></div>
          </form>`;
        };
        const openContentEditor = (kind, record = {}, slot = '') => {
          const heading = kind === 'member' ? 'Department member' : kind === 'review' ? 'Customer review' : 'Interview board member';
          openModal(`${record.id ? 'Edit' : 'Add'} ${heading}`, 'Only explicitly published content is visible publicly.', recordFormHtml(kind, record, slot));
          const form = document.querySelector('[data-about-record-form]');
          const imageInput = form.querySelector('[data-about-image-file]');
          let pendingImageFile = null;
          const previewCroppedFile = (croppedFile) => {
            pendingImageFile = croppedFile;
            const preview = form.querySelector('[data-about-image-preview]');
            const previewUrl = URL.createObjectURL(croppedFile);
            preview.addEventListener('load', () => URL.revokeObjectURL(previewUrl), { once: true });
            preview.src = previewUrl;
            preview.hidden = false;
          };
          imageInput.addEventListener('change', () => {
            const file = imageInput.files?.[0];
            if (!file) return;
            imageInput.value = '';
            if (!['image/jpeg', 'image/png'].includes(file.type)) {
              showToast('Choose a JPEG or PNG image.');
              return;
            }
            openImageCropEditor(file, {
              title: `${heading} photo`,
              aspectRatio: 1,
              circular: true,
              onApply: previewCroppedFile,
            });
          });
          form.querySelector('[data-about-recrop]')?.addEventListener('click', async () => {
            try {
              const response = await fetch(`/api/admin/about/images/${encodeURIComponent(record.image)}`, { credentials: 'same-origin' });
              if (!response.ok) throw new Error('The saved image could not be loaded for cropping.');
              const blob = await response.blob();
              const file = new File([blob], `saved-image.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type });
              openImageCropEditor(file, { title: `${heading} photo`, aspectRatio: 1, circular: true, onApply: previewCroppedFile });
            } catch (err) { showToast(err.message); }
          });
          form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const formData = new FormData(form);
            const payload = Object.fromEntries(formData.entries());
            payload.displayOrder = Number(payload.displayOrder || 0);
            if (payload.removeImage) payload.image = '';
            delete payload.removeImage;
            if (kind === 'review') payload.rating = payload.rating ? Number(payload.rating) : null;
            if (kind === 'member') payload.skills = String(payload.skills || '').split(',').map((skill) => skill.trim()).filter(Boolean);
            try {
              if (pendingImageFile) {
                const imageForm = new FormData();
                imageForm.append('image', pendingImageFile);
                const uploaded = await api('/api/admin/about/images', { method: 'POST', body: imageForm });
                payload.image = uploaded.image;
              }
              let url;
              let method;
              if (kind === 'member') {
                url = `/api/admin/about/departments/${encodeURIComponent(slot)}/members${record.id ? `/${encodeURIComponent(record.id)}` : ''}`;
                method = record.id ? 'PUT' : 'POST';
              } else {
                const base = kind === 'review' ? 'reviews' : 'interview-board';
                url = `/api/admin/about/${base}${record.id ? `/${encodeURIComponent(record.id)}` : ''}`;
                method = record.id ? 'PUT' : 'POST';
              }
              await api(url, { method, body: payload });
              closeModal();
              showToast(record.id ? 'Content updated.' : 'Content added.');
              renderAdminView();
            } catch (err) { showToast(err.message); }
          });
        };

        const allAboutRecords = [
          ...(about.leadership || []),
          ...(about.departments || []),
          ...(about.departments || []).flatMap((department) => department.members || []),
          ...(about.reviews || []),
          ...(about.interviewBoard || []),
        ];
        const summary = [
          ['Departments', about.departments?.length || 0],
          ['Department members', (about.departments || []).reduce((total, department) => total + (department.members?.length || 0), 0)],
          ['Customer reviews', about.reviews?.length || 0],
          ['Interview board', about.interviewBoard?.length || 0],
          ['Published content', allAboutRecords.filter((record) => record.status === 'published').length],
          ['Draft / unpublished', allAboutRecords.filter((record) => ['draft', 'unpublished'].includes(record.status)).length],
        ];
        body.innerHTML = `
          <div class="about-cms-summary">${summary.map(([label, count]) => `<article class="kpi-card"><span class="kpi-label">${esc(label)}</span><div class="kpi-value">${count}</div></article>`).join('')}</div>
          <div class="callout callout-info">Draft and unpublished records remain private. Public About content is shown only after an administrator publishes it.</div>
          <nav class="about-cms-tabs" aria-label="About content management">${aboutTabs.map(([id, label]) => `<button type="button" class="btn ${state.aboutTab === id ? 'btn-primary' : 'btn-secondary'} btn-sm" data-about-tab="${id}">${label}</button>`).join('')}</nav>
          <div class="about-cms-content" data-about-cms-content></div>`;
        body.querySelectorAll('[data-about-tab]').forEach((button) => button.addEventListener('click', () => {
          state.aboutTab = button.dataset.aboutTab;
          renderAdminView();
        }));
        const content = body.querySelector('[data-about-cms-content]');
        if (state.aboutTab === 'leadership') {
          content.innerHTML = `<div class="callout callout-info">Edit each leadership profile’s name, designation, and message here. Manage portrait uploads in Site Settings; publish each profile here when ready.</div>
            <div class="about-cms-list">${(about.leadership || []).map((leader) => `<article class="about-cms-item about-leadership-item">
              <div><h3>${esc(leader.name)}</h3><p>${esc(leader.designation)}</p><span>${badgeFor(leader.status)}</span>
                ${leader.photoConfigured ? '<small class="field-help">Approved portrait ready</small>' : '<small class="field-help">Upload an approved portrait in Site Settings before publishing.</small>'}</div>
              <div class="about-cms-actions"><button type="button" class="btn btn-secondary btn-sm" data-preview-leader="${esc(leader.slot)}">Preview</button>
                <button type="button" class="btn ${leader.status === 'published' ? 'btn-secondary' : 'btn-primary'} btn-sm" data-leadership-status="${esc(leader.slot)}" data-status="${leader.status === 'published' ? 'unpublished' : 'published'}" ${leader.status !== 'published' && !leader.photoConfigured ? 'disabled' : ''}>${leader.status === 'published' ? 'Unpublish' : 'Publish profile'}</button></div>
              <form class="field-grid about-leadership-form" data-leadership-form="${esc(leader.slot)}">
                <div class="field-group"><label class="field-label">Name</label><input class="input" name="name" maxlength="160" required value="${escapeValue(leader.name)}" /></div>
                <div class="field-group"><label class="field-label">Designation</label><input class="input" name="designation" maxlength="160" required value="${escapeValue(leader.designation)}" /></div>
                <div class="field-group field-full"><label class="field-label">Profile message</label><textarea class="textarea" name="message" maxlength="2500">${escapeValue(leader.message)}</textarea></div>
                <div class="field-group field-full"><button type="submit" class="btn btn-primary btn-sm">Save profile details</button></div>
              </form>
            </article>`).join('')}</div>`;
          content.querySelectorAll('[data-leadership-form]').forEach((form) => form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const leader = about.leadership.find((entry) => entry.slot === form.dataset.leadershipForm);
            if (!leader) return;
            const values = Object.fromEntries(new FormData(form).entries());
            try {
              await api(`/api/admin/about/leadership/${encodeURIComponent(leader.slot)}`, {
                method: 'PUT',
                body: values,
              });
              showToast('Leadership profile updated.');
              renderAdminView();
            } catch (err) { showToast(err.message); }
          }));
          content.querySelectorAll('[data-preview-leader]').forEach((button) => {
            const leader = about.leadership.find((entry) => entry.slot === button.dataset.previewLeader);
            button.addEventListener('click', () => { if (leader) showAboutPreview('leadership', leader); });
          });
          content.querySelectorAll('[data-leadership-status]').forEach((button) => button.addEventListener('click', async () => {
            try { await setAboutStatus(`/api/admin/about/leadership/${encodeURIComponent(button.dataset.leadershipStatus)}`, button.dataset.status); }
            catch (err) { showToast(err.message); }
          }));
        } else if (state.aboutTab === 'departments') {
          content.innerHTML = `<div class="about-department-admin-grid">${(about.departments || []).map((department) => `<article class="about-department-admin-card">
            <header><div><span class="field-help">Department group ${department.slot} of 4</span><h3>${department.name ? esc(department.name) : 'Unconfigured department'}</h3></div>${badgeFor(department.status)}</header>
            <form data-department-form="${department.slot}" class="field-grid">
              <div class="field-group"><label class="field-label">Department name</label><input class="input" name="name" maxlength="160" value="${escapeValue(department.name)}" /></div>
              <div class="field-group"><label class="field-label">Icon or short label (optional)</label><input class="input" name="icon" maxlength="40" value="${escapeValue(department.icon)}" /></div>
              <div class="field-group field-full"><label class="field-label">Description</label><textarea class="textarea" name="description" maxlength="1000">${escapeValue(department.description)}</textarea></div>
              <div class="field-group"><label class="field-label">Display order</label><input class="input" name="displayOrder" type="number" min="0" max="500" value="${Number.isInteger(department.displayOrder) ? department.displayOrder : department.slot}" /></div>
              <div class="field-group"><label class="field-label">Status</label><select class="select" name="status">${['draft', 'unpublished', 'published', 'archived'].map((status) => `<option value="${status}" ${(department.status || 'draft') === status ? 'selected' : ''}>${status}</option>`).join('')}</select></div>
              <div class="field-group field-full"><button type="submit" class="btn btn-primary btn-sm">Save department</button></div>
            </form>
            <div class="about-member-admin-list"><div class="about-cms-section-header"><h4>Members</h4><div><button type="button" class="btn btn-secondary btn-sm" data-preview-department="${department.slot}">Preview department</button> <button type="button" class="btn btn-secondary btn-sm" data-add-member="${department.slot}">Add member</button></div></div>
              ${(department.members || []).map((member) => `<div class="about-cms-row"><div><strong>${esc(member.name)}</strong><small>${esc(member.designation)} ${badgeFor(member.status)}</small></div>
                <div><button type="button" class="btn btn-secondary btn-sm" data-preview-member="${department.slot}" data-record="${esc(member.id)}">Preview</button>
                <button type="button" class="btn btn-secondary btn-sm" data-edit-member="${department.slot}" data-record="${esc(member.id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" data-delete-member="${department.slot}" data-record="${esc(member.id)}">Delete</button></div></div>`).join('') || '<p class="field-help">No member profiles configured.</p>'}
            </div></article>`).join('')}</div>`;
          content.querySelectorAll('[data-preview-department]').forEach((button) => button.addEventListener('click', () => {
            const department = about.departments.find((entry) => String(entry.slot) === button.dataset.previewDepartment);
            if (department) showAboutPreview('department', department);
          }));
          content.querySelectorAll('[data-preview-member]').forEach((button) => button.addEventListener('click', () => {
            const department = about.departments.find((entry) => String(entry.slot) === button.dataset.previewMember);
            const member = department?.members.find((entry) => entry.id === button.dataset.record);
            if (member) showAboutPreview('member', member, department);
          }));
          content.querySelectorAll('[data-department-form]').forEach((form) => form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const values = Object.fromEntries(new FormData(form).entries());
            values.displayOrder = Number(values.displayOrder || 0);
            try {
              await api(`/api/admin/about/departments/${form.dataset.departmentForm}`, { method: 'PUT', body: values });
              showToast('Department saved.');
              renderAdminView();
            } catch (err) { showToast(err.message); }
          }));
          content.querySelectorAll('[data-add-member]').forEach((button) => button.addEventListener('click', () => openContentEditor('member', {}, button.dataset.addMember)));
          content.querySelectorAll('[data-edit-member]').forEach((button) => button.addEventListener('click', () => {
            const department = about.departments.find((entry) => String(entry.slot) === button.dataset.editMember);
            const member = department?.members.find((entry) => entry.id === button.dataset.record);
            if (member) openContentEditor('member', member, button.dataset.editMember);
          }));
          content.querySelectorAll('[data-delete-member]').forEach((button) => button.addEventListener('click', async () => {
            if (!window.confirm('Delete this department member?')) return;
            try {
              await api(`/api/admin/about/departments/${button.dataset.deleteMember}/members/${encodeURIComponent(button.dataset.record)}`, { method: 'DELETE' });
              showToast('Member deleted.');
              renderAdminView();
            } catch (err) { showToast(err.message); }
          }));
        } else {
          const isReview = state.aboutTab === 'reviews';
          const records = isReview ? about.reviews || [] : about.interviewBoard || [];
          const kind = isReview ? 'review' : 'interview';
          content.innerHTML = `<div class="about-cms-section-header"><div><h3>${isReview ? 'Customer Reviews' : 'Interview Board'}</h3><p class="section-desc">${isReview ? 'Manage real customer feedback; no sample testimonials are shown.' : 'Manage interview board profiles and publish only approved members.'}</p></div>
            <button type="button" class="btn btn-primary btn-sm" data-add-record>Add ${isReview ? 'review' : 'member'}</button></div>
            <div class="about-cms-list">${records.map((record) => `<article class="about-cms-item">
              <div><h3>${esc(record.name)}</h3><p>${esc(record.designation)}${isReview && record.organization ? ` · ${esc(record.organization)}` : ''}${!isReview && record.department ? ` · ${esc(record.department)}` : ''}</p>
                ${isReview ? `<p>${esc(record.text)}</p>` : record.bio ? `<p>${esc(record.bio)}</p>` : ''}${badgeFor(record.status)}</div>
              <div class="about-cms-actions"><button type="button" class="btn btn-secondary btn-sm" data-preview-record="${esc(record.id)}">Preview</button>
                <button type="button" class="btn btn-secondary btn-sm" data-edit-record="${esc(record.id)}">Edit</button>
                <button type="button" class="btn ${record.status === 'published' ? 'btn-secondary' : 'btn-primary'} btn-sm" data-toggle-record="${esc(record.id)}" data-status="${record.status === 'published' ? 'unpublished' : 'published'}">${record.status === 'published' ? 'Unpublish' : 'Publish'}</button>
                <button type="button" class="btn btn-danger btn-sm" data-delete-record="${esc(record.id)}">Delete</button></div>
            </article>`).join('') || `<div class="empty-state">No ${isReview ? 'reviews' : 'interview board members'} have been added.</div>`}</div>`;
          content.querySelector('[data-add-record]').addEventListener('click', () => openContentEditor(kind));
          content.querySelectorAll('[data-edit-record]').forEach((button) => button.addEventListener('click', () => {
            const record = records.find((entry) => entry.id === button.dataset.editRecord);
            if (record) openContentEditor(kind, record);
          }));
          content.querySelectorAll('[data-preview-record]').forEach((button) => button.addEventListener('click', () => {
            const record = records.find((entry) => entry.id === button.dataset.previewRecord);
            if (record) showAboutPreview(kind, record);
          }));
          content.querySelectorAll('[data-toggle-record]').forEach((button) => button.addEventListener('click', async () => {
            const record = records.find((entry) => entry.id === button.dataset.toggleRecord);
            if (!record) return;
            try { await setAboutStatus(`/api/admin/about/${isReview ? 'reviews' : 'interview-board'}/${encodeURIComponent(record.id)}`, button.dataset.status, record); }
            catch (err) { showToast(err.message); }
          }));
          content.querySelectorAll('[data-delete-record]').forEach((button) => button.addEventListener('click', async () => {
            if (!window.confirm(`Delete this ${isReview ? 'review' : 'interview board profile'}?`)) return;
            try {
              await api(`/api/admin/about/${isReview ? 'reviews' : 'interview-board'}/${encodeURIComponent(button.dataset.deleteRecord)}`, { method: 'DELETE' });
              showToast('Content deleted.');
              renderAdminView();
            } catch (err) { showToast(err.message); }
          }));
        }
      } else if (state.adminTab === 'settings') {
        const s = state.settings;
        const brandAssetSlots = [
          { id: 'logo', title: 'Company logo', description: 'JPEG or PNG, up to 5 MB.', alt: 'Company logo preview', placeholder: 'Logo' },
          { id: 'banner', title: 'Official banner', description: 'Used on the Home, Apply, and About pages.', alt: 'Official banner preview', placeholder: 'Banner' },
          { id: 'chairman', title: 'Chairman photo', description: 'Use the actual approved leadership portrait.', alt: 'Chairman photo preview', placeholder: 'MR' },
          { id: 'viceChairman', title: 'Vice Chairman photo', description: 'Use the actual approved leadership portrait.', alt: 'Vice Chairman photo preview', placeholder: 'NM' },
        ];
        body.innerHTML = `
          <section class="card brand-assets-manager" aria-labelledby="brand-assets-title">
            <div class="section-header"><h3 class="section-title" id="brand-assets-title">Brand Images</h3><p class="section-desc">Choose a JPEG or PNG, then drag to reposition and zoom to crop before applying. Replacements apply immediately. Maximum file size: 5 MB.</p></div>
            <div class="brand-assets-grid">
              ${brandAssetSlots.map((asset) => `
                <article class="brand-asset-card">
                  <div class="brand-asset-preview ${asset.id === 'banner' ? 'brand-asset-preview-banner' : ''}">
                    <img data-brand-preview="${asset.id}" src="${asset.id === 'chairman' || asset.id === 'viceChairman' ? `/api/admin/about/leadership/${asset.id}/image` : `/api/brand-assets/${asset.id}`}" alt="${asset.alt}" ${asset.id === 'chairman' || asset.id === 'viceChairman' ? 'hidden' : ''} />
                    ${(asset.id === 'chairman' || asset.id === 'viceChairman') ? `<span data-brand-placeholder="${asset.id}" aria-hidden="true">${asset.placeholder}</span>` : ''}
                  </div>
                  <div class="brand-asset-copy"><strong>${asset.title}</strong><small>${asset.description}</small></div>
                  <input class="brand-asset-input" id="brand-upload-${asset.id}" data-brand-upload="${asset.id}" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" />
                  <label class="brand-asset-upload-label" for="brand-upload-${asset.id}">Choose image</label>
                  <button type="button" class="btn btn-secondary btn-sm" data-brand-clear="${asset.id}" ${s.brandAssets?.[asset.id] ? '' : 'disabled'}>${asset.id === 'logo' || asset.id === 'banner' ? 'Restore default' : 'Remove photo'}</button>
                </article>`).join('')}
            </div>
          </section>
          <form class="card" id="admin-settings-form">
            <div class="section-body field-grid">
              <div class="field-group"><label class="field-label">Company Name</label><input class="input" name="companyName" value="${esc(s.companyName)}" /></div>
              <div class="field-group"><label class="field-label">Recruitment Title</label><input class="input" name="recruitmentTitle" value="${esc(s.recruitmentTitle)}" /></div>
              <div class="field-group field-full"><label class="field-label">Tagline</label><input class="input" name="tagline" value="${esc(s.tagline)}" /></div>
              <div class="field-group"><label class="field-label">Official Contact Email (About)</label><input class="input" name="officialEmail" type="email" value="${esc(s.officialEmail)}" /></div>
              <div class="field-group"><label class="field-label">Support Email (Footer)</label><input class="input" name="supportEmail" type="email" value="${esc(s.supportEmail)}" /></div>
              <div class="field-group"><label class="field-label">Duration</label><input class="input" name="internshipDuration" value="${esc(s.internshipDuration)}" /></div>
              <div class="field-group"><label class="field-label">Weekly Commitment</label><input class="input" name="weeklyCommitment" value="${esc(s.weeklyCommitment)}" /></div>
              <div class="field-group"><label class="field-label">Location</label><input class="input" name="location" value="${esc(s.location)}" /></div>
              <div class="field-group" style="justify-content:center;"><label class="decl-item ${s.applicationsOpen ? 'checked' : ''}" style="margin:0;"><input type="checkbox" name="applicationsOpen" ${s.applicationsOpen ? 'checked' : ''} /><span><strong>Applications Open</strong></span></label></div>
              <div class="field-group field-full"><label class="field-label">Announcement Banner</label><input class="input" name="announcementBanner" value="${esc(s.announcementBanner)}" /></div>
              <div class="field-group field-full"><label class="field-label">Unpaid Notice</label><textarea class="textarea" name="unpaidNotice">${esc(s.unpaidNotice)}</textarea></div>
              <div class="field-group field-full"><label class="field-label">About Summary</label><textarea class="textarea" name="aboutSummary">${esc(s.aboutSummary)}</textarea></div>
              <div class="field-group"><label class="field-label">Mission</label><textarea class="textarea" name="aboutMission">${esc(s.aboutMission)}</textarea></div>
              <div class="field-group"><label class="field-label">Vision</label><textarea class="textarea" name="aboutVision">${esc(s.aboutVision)}</textarea></div>
              <div class="field-group field-full"><label class="field-label">Chairman’s Message</label><textarea class="textarea" name="chairmanMessage">${esc(s.chairmanMessage || '')}</textarea></div>
              <div class="field-group field-full"><label class="field-label">Vice Chairman’s Message</label><textarea class="textarea" name="managingDirectorMessage">${esc(s.managingDirectorMessage || '')}</textarea></div>
              <div class="field-group field-full"><label class="field-label">Confirmation Message</label><textarea class="textarea" name="confirmationMessage">${esc(s.confirmationMessage)}</textarea></div>
            </div>
            <div class="section-footer"><span></span><button type="submit" class="btn btn-primary">Save Live Settings</button></div>
          </form>`;
        document.getElementById('admin-settings-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = Object.fromEntries(new FormData(e.target).entries());
          payload.applicationsOpen = e.target.querySelector('[name="applicationsOpen"]').checked;
          try { const res = await api('/api/admin/settings', { method: 'PUT', body: payload }); state.settings = res.settings; syncShell(); showToast(res.message); }
          catch (err) { showToast(err.message); }
        });
        const updateBrandPreview = (slot) => {
          const image = body.querySelector(`[data-brand-preview="${slot}"]`);
          const placeholder = body.querySelector(`[data-brand-placeholder="${slot}"]`);
          if (!image) return;
          if (placeholder) {
            image.hidden = true;
            placeholder.hidden = false;
          }
          image.onload = () => {
            image.hidden = false;
            if (placeholder) placeholder.hidden = true;
          };
          image.onerror = () => {
            image.hidden = true;
            if (placeholder) placeholder.hidden = false;
          };
          image.src = slot === 'chairman' || slot === 'viceChairman'
            ? `/api/admin/about/leadership/${slot}/image?v=${Date.now()}`
            : `/api/brand-assets/${slot}?v=${Date.now()}`;
        };
        const uploadBrandImage = async (slot, file) => {
          const formData = new FormData();
          formData.append('image', file);
          const result = await api(`/api/admin/brand-assets/${encodeURIComponent(slot)}`, { method: 'POST', body: formData });
          state.settings.brandAssets = result.brandAssets;
          body.querySelector(`[data-brand-clear="${slot}"]`).disabled = false;
          updateBrandPreview(slot);
          showToast(result.message);
        };
        const openBrandImageEditor = (slot, file) => {
          const asset = brandAssetSlots.find((item) => item.id === slot);
          openImageCropEditor(file, {
            title: asset?.title || 'Brand image',
            aspectRatio: slot === 'banner' ? 16 / 9 : 1,
            circular: slot === 'chairman' || slot === 'viceChairman',
            onApply: (croppedFile) => uploadBrandImage(slot, croppedFile),
          });
        };
        body.querySelectorAll('[data-brand-upload]').forEach((input) => {
          input.addEventListener('change', async () => {
            const file = input.files?.[0];
            if (!file) return;
            const slot = input.dataset.brandUpload;
            input.value = '';
            if (!['image/jpeg', 'image/png'].includes(file.type)) {
              showToast('Choose a JPEG or PNG image.');
              return;
            }
            openBrandImageEditor(slot, file);
          });
        });
        body.querySelectorAll('[data-brand-clear]').forEach((button) => {
          button.addEventListener('click', async () => {
            try {
              const result = await api(`/api/admin/brand-assets/${encodeURIComponent(button.dataset.brandClear)}`, { method: 'DELETE' });
              state.settings.brandAssets = result.brandAssets;
              button.disabled = true;
              updateBrandPreview(button.dataset.brandClear);
              showToast(result.message);
            } catch (err) {
              showToast(err.message);
            }
          });
        });
      } else if (state.adminTab === 'email') {
        const [smtp, outboxRes] = await Promise.all([api('/api/admin/smtp'), api('/api/admin/outbox')]);
        body.innerHTML = `
          <div class="callout callout-info">For Gmail use <strong>smtp.gmail.com</strong>, port <strong>465</strong> with SSL/TLS enabled, or port <strong>587</strong> with SSL/TLS disabled. Use the account’s Google App Password (not its regular password); From Email must be that account or an authorized alias. Save settings, then send a test email before retrying registration.</div>
          <form class="card" id="smtp-form" style="margin-bottom:20px;">
            <div class="section-header"><h3 class="section-title" style="font-size:1.1rem;">Encrypted SMTP Configuration</h3><p class="section-desc">Stored with AES-256-GCM authenticated encryption (source: <strong>${esc(smtp.source)}</strong>). Passwords are never returned by the API.</p></div>
            <div class="section-body field-grid">
              <div class="field-group field-full"><label class="decl-item ${smtp.enabled ? 'checked' : ''}" style="margin:0;"><input type="checkbox" name="enabled" ${smtp.enabled ? 'checked' : ''} /><span><strong>Enable Live SMTP Email Delivery</strong></span></label></div>
              <div class="field-group"><label class="field-label">Host</label><input class="input" name="host" value="${esc(smtp.host)}" /></div>
              <div class="field-group"><label class="field-label">Port</label><input class="input" name="port" type="number" value="${esc(smtp.port)}" /></div>
              <div class="field-group"><label class="field-label">Username</label><input class="input" name="user" value="${esc(smtp.user)}" /></div>
              <div class="field-group"><label class="field-label">App Password ${smtp.hasPassword ? '<span class="badge badge-open">Encrypted &amp; Saved</span>' : ''}</label><input class="input" name="pass" type="password" placeholder="Leave blank to keep saved password" /></div>
              <div class="field-group"><label class="field-label">From Name</label><input class="input" name="fromName" value="${esc(smtp.fromName)}" /></div>
              <div class="field-group"><label class="field-label">From Email</label><input class="input" name="fromEmail" value="${esc(smtp.fromEmail)}" /></div>
              <div class="field-group field-full"><label class="decl-item ${smtp.secure ? 'checked' : ''}" style="margin:0;"><input type="checkbox" name="secure" ${smtp.secure ? 'checked' : ''} /><span>Use SSL/TLS (port 465)</span></label></div>
            </div>
            <div class="section-footer">
              <div style="display:flex;gap:8px;"><input class="input" id="test-mail-to" value="${esc(state.user.email)}" style="max-width:230px;padding:8px;" /><button type="button" class="btn btn-secondary btn-sm" id="btn-test-mail">Send Test</button></div>
              <button type="submit" class="btn btn-primary">Save Encrypted SMTP</button>
            </div>
          </form>
          <div class="table-card">${outboxRes.emails.length ? `<table class="data-table"><thead><tr><th>To</th><th>Subject</th><th>Type</th><th>Status</th><th>Time</th><th>View</th></tr></thead><tbody>${outboxRes.emails.map((e) => `<tr><td>${esc(e.to)}</td><td>${esc(e.subject)}</td><td><span class="badge badge-indigo">${esc(e.category)}</span></td><td><span class="badge ${e.status === 'sent_smtp' ? 'badge-open' : 'badge-closed'}">${esc(e.status)}</span>${e.error ? `<br /><small class="field-help">${esc(e.error)}</small>` : ''}</td><td>${esc(new Date(e.sentAt).toLocaleString())}</td><td>${e.redacted ? '<span class="badge badge-slate">Redacted</span>' : `<button type="button" class="btn btn-secondary btn-sm" data-mail-id="${esc(e.id)}">HTML</button>`}</td></tr>`).join('')}</tbody></table>` : '<div class="empty-state">No delivery records yet.</div>'}</div>`;

        document.getElementById('smtp-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          try { const res = await api('/api/admin/smtp', { method: 'PUT', body: { enabled: f.enabled.checked, host: f.host.value, port: Number(f.port.value), secure: f.secure.checked, user: f.user.value, pass: f.pass.value, fromName: f.fromName.value, fromEmail: f.fromEmail.value } }); state.emailConfigured = res.emailConfigured; showToast(res.message); renderAdminView(); }
          catch (err) { showToast(err.message); }
        });
        document.getElementById('btn-test-mail').addEventListener('click', async () => {
          try { await api('/api/admin/smtp/test', { method: 'POST', body: { to: document.getElementById('test-mail-to').value } }); showToast('Test email sent!'); renderAdminView(); }
          catch (err) { showToast(err.message); }
        });
        body.querySelectorAll('[data-mail-id]').forEach((b) => b.addEventListener('click', async () => {
          const { email } = await api(`/api/admin/outbox/${encodeURIComponent(b.dataset.mailId)}`);
          openModal(email.subject, `To: ${email.to}`, `<iframe sandbox="" referrerpolicy="no-referrer" style="width:100%;height:540px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;" srcdoc="${esc(email.html)}"></iframe>`);
        }));
      } else if (state.adminTab === 'sessions') {
        const { sessions } = await api('/api/admin/sessions');
        body.innerHTML = `<div class="table-card"><table class="data-table"><thead><tr><th>User</th><th>Role</th><th>Last Active</th><th>User Agent</th><th>Action</th></tr></thead><tbody>${sessions.map((s) => `<tr><td><strong>${esc(s.user?.name || '—')}</strong><br /><small>${esc(s.user?.email || '')}</small></td><td><span class="badge badge-indigo">${esc(s.user?.role || '')}</span></td><td>${esc(new Date(s.lastActiveAt).toLocaleString())}</td><td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(s.userAgent)}</td><td><button type="button" class="btn btn-danger btn-sm" data-revoke-sid="${esc(s.id)}">Revoke</button></td></tr>`).join('')}</tbody></table></div>`;
        body.querySelectorAll('[data-revoke-sid]').forEach((b) => b.addEventListener('click', async () => {
          await api(`/api/admin/sessions/${encodeURIComponent(b.dataset.revokeSid)}`, { method: 'DELETE' });
          showToast('Session revoked'); renderAdminView();
        }));
      } else if (state.adminTab === 'audit') {
        const { logs, pagination } = await api(`/api/admin/audit-logs?page=${state.auditPage}&limit=25`);
        body.innerHTML = `
          <div class="table-card">${logs.length ? `<table class="data-table"><thead><tr><th>Time</th><th>Action</th><th>Actor</th><th>Target</th></tr></thead><tbody>${logs.map((l) => `<tr><td>${esc(new Date(l.createdAt).toLocaleString())}</td><td><span class="badge badge-blue">${esc(l.action)}</span></td><td>${esc(l.actorEmail || 'system')} (${esc(l.actorRole || '—')})</td><td>${esc(l.targetType)} ${esc(l.targetId)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty-state">No audit logs yet.</div>'}</div>
          <div style="display:flex;justify-content:space-between;margin-top:12px;"><span>Page ${pagination.page} of ${pagination.totalPages}</span><div style="display:flex;gap:8px;"><button class="btn btn-secondary btn-sm" id="aud-prev" ${pagination.page <= 1 ? 'disabled' : ''}>← Prev</button><button class="btn btn-secondary btn-sm" id="aud-next" ${pagination.page >= pagination.totalPages ? 'disabled' : ''}>Next →</button></div></div>`;
        document.getElementById('aud-prev')?.addEventListener('click', () => { state.auditPage = Math.max(1, state.auditPage - 1); renderAdminView(); });
        document.getElementById('aud-next')?.addEventListener('click', () => { state.auditPage = Math.min(pagination.totalPages, state.auditPage + 1); renderAdminView(); });
      } else if (state.adminTab === 'security') {
        body.innerHTML = `
          <div class="field-grid">
            <form class="card" id="pw-form">
              <div class="section-header"><h3 class="section-title" style="font-size:1.1rem;">Change Password</h3><p class="section-desc">Min 8 characters with upper, lower, number, and symbol. Revokes all other devices.</p></div>
              <div class="section-body" style="display:flex;flex-direction:column;gap:12px;">
                <input class="input" type="password" name="currentPassword" placeholder="Current password" required />
                <input class="input" type="password" name="newPassword" placeholder="New strong password" required />
              </div>
              <div class="section-footer"><button type="button" class="btn btn-secondary btn-sm" id="sec-logout-all">Logout All Devices</button><button type="submit" class="btn btn-primary">Update Password</button></div>
            </form>
            <div class="card">
              <div class="section-header"><h3 class="section-title" style="font-size:1.1rem;">Multi-Factor Authentication (TOTP)</h3><p class="section-desc">Status: <span class="badge ${state.user.mfaEnabled ? 'badge-open' : 'badge-amber'}">${state.user.mfaEnabled ? 'Enabled' : 'Not Enabled'}</span> ${state.mfaRequiredForPrivileged ? '• Required by policy' : '• Optional'}</p></div>
              <div class="section-body" id="mfa-box">
                ${state.mfaSetupData
                  ? `<p style="font-size:0.84rem;">Add this key to your authenticator app${state.user.mfaEnabled ? ' (your current authenticator remains active until you confirm this replacement)' : ''}:</p><code style="display:block;padding:8px;background:#f1f5f9;border-radius:8px;word-break:break-all;">${esc(state.mfaSetupData.secretBase32)}</code><p style="font-size:0.78rem;margin:8px 0 4px;"><strong>Save Backup Codes:</strong></p><code style="display:block;padding:8px;background:#fffbeb;border-radius:8px;font-size:0.78rem;">${esc(state.mfaSetupData.backupCodes.join('  '))}</code><form id="mfa-enable-form" style="display:flex;gap:8px;margin-top:10px;"><input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" aria-label="Authenticator code" placeholder="6-digit code" required /><button type="submit" class="btn btn-primary btn-sm">Enable</button></form>`
                  : state.user.mfaEnabled
                    ? `<form id="mfa-disable-form" style="display:flex;flex-direction:column;gap:10px;"><label class="field-label">Current authenticator or backup code</label><input class="input" name="currentCode" autocomplete="one-time-code" placeholder="123456 or XXXXX-XXXXX" required /><label class="field-label">Password confirmation</label><input class="input" type="password" name="password" autocomplete="current-password" placeholder="Current password" required /><button type="submit" class="btn btn-danger btn-sm" ${state.mfaRequiredForPrivileged ? 'disabled aria-describedby="mfa-policy-note"' : ''}>Disable MFA</button>${state.mfaRequiredForPrivileged ? '<span id="mfa-policy-note" class="field-help">MFA cannot be disabled while the privileged-account policy is enabled.</span>' : ''}</form><form id="mfa-reset-form" style="display:flex;flex-direction:column;gap:10px;margin-top:14px;"><label class="field-label">Current factor required to replace authenticator</label><input class="input" name="currentCode" autocomplete="one-time-code" placeholder="Authenticator or unused backup code" required /><button type="submit" class="btn btn-secondary btn-sm">Replace Authenticator</button></form>`
                    : `<button type="button" class="btn btn-primary" id="btn-mfa-start">Set Up Authenticator MFA</button>`}
              </div>
            </div>
          </div>`;

        document.getElementById('pw-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try { const res = await api('/api/auth/change-password', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) }); state.user = res.user; showToast(res.message); renderAdminView(); }
          catch (err) { showToast(err.message); }
        });
        document.getElementById('sec-logout-all').addEventListener('click', async () => {
          await api('/api/auth/logout-all', { method: 'POST' }); state.user = null; showToast('Signed out from all devices'); navigate('apply');
        });
        document.getElementById('btn-mfa-start')?.addEventListener('click', async () => {
          try { state.mfaSetupData = await api('/api/auth/mfa/setup', { method: 'POST' }); renderAdminView(); }
          catch (err) { showToast(err.message); }
        });
        document.getElementById('mfa-enable-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try { const res = await api('/api/auth/mfa/enable', { method: 'POST', body: { code: e.target.code.value } }); state.user.mfaEnabled = true; state.mfaVerified = true; state.mfaSetupData = null; showToast(res.message); renderAdminView(); }
          catch (err) { showToast(err.message); }
        });
        document.getElementById('mfa-reset-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            state.mfaSetupData = await api('/api/auth/mfa/setup', { method: 'POST', body: { currentCode: e.target.currentCode.value } });
            renderAdminView();
          } catch (err) { showToast(err.message); }
        });
        document.getElementById('mfa-disable-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try { const res = await api('/api/auth/mfa/disable', { method: 'POST', body: { password: e.target.password.value, currentCode: e.target.currentCode.value } }); state.user.mfaEnabled = false; state.mfaSetupData = null; showToast(res.message); renderAdminView(); }
          catch (err) { showToast(err.message); }
        });
      }
    } catch (err) {
      body.innerHTML = `<div class="callout callout-error">${esc(err.message)}</div>`;
    }
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  async function boot() {
    loadDraft();
    initializeCookieConsent();

    const useStaticLogoFallback = (img) => {
      if (img.dataset.staticLogoFallback) return;
      img.dataset.staticLogoFallback = 'true';
      img.src = '/assets/logo.jpg';
    };
    document.addEventListener('error', (event) => {
      const img = event.target;
      if (img instanceof HTMLImageElement && img.getAttribute('src') === '/api/brand-assets/logo') {
        useStaticLogoFallback(img);
      }
    }, true);
    document.querySelectorAll('img[src="/api/brand-assets/logo"]').forEach((img) => {
      if (img.complete && img.naturalWidth === 0) useStaticLogoFallback(img);
    });

    document.querySelectorAll('[data-nav]').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); navigate(el.dataset.nav); }));
    document.getElementById('mobile-menu-btn').addEventListener('click', (e) => {
      const open = document.getElementById('main-nav').classList.toggle('open');
      e.currentTarget.setAttribute('aria-expanded', String(open));
    });
    document.getElementById('app-modal-close').addEventListener('click', closeModal);
    document.getElementById('app-modal').addEventListener('click', (e) => { if (e.target.id === 'app-modal') closeModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

    try {
      const cfg = await api('/api/config');
      state.settings = cfg.settings;
      state.roles = cfg.roles;
      state.emailConfigured = cfg.emailConfigured;
      state.csrfToken = cfg.csrfToken || '';
      state.user = cfg.user;
      state.mfaVerified = cfg.mfaVerified !== false;
      state.mfaRequiredForPrivileged = Boolean(cfg.mfaRequiredForPrivileged);
      prefillFromUser();
    } catch (err) {
      showToast('Could not load server configuration: ' + err.message, 5000);
    }

    const hashView = (window.location.hash || '#home').replace('#', '');
    navigate(['home', 'apply', 'about', 'auth', 'my', 'hr', 'admin'].includes(hashView) ? hashView : 'home');
    if (hashView === 'cookie-settings') openCookiePreferences();
  }

  boot();
})();
