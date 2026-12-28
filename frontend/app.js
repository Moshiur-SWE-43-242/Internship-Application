/**
 * M-Square Devs — Internship Recruitment 2026 Full-Stack Portal
 * SPA Engine: Apply (Dual/Tri Semester), About & Role Specs, Email OTP Auth, HR Dashboard, Admin Panel
 */
(() => {
  'use strict';

  const DRAFT_KEY = 'msd_v2_draft';
  const MAX_PDF_MB = 10;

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

  // Role-specific question schemas (exact 9 questions per role)
  const ROLE_QUESTIONS = {
    frontend: [
      { name: 'fe_tech', type: 'checkboxes', label: 'Which technologies do you know?', options: ['HTML', 'CSS', 'JavaScript', 'React.js', 'Next.js', 'TypeScript', 'Tailwind CSS'], allowOther: true, required: true, full: true },
      { name: 'fe_htmlCss', type: 'scale', label: 'Rate your HTML/CSS skills (1–5).', required: true },
      { name: 'fe_js', type: 'scale', label: 'Rate your JavaScript skills (1–5).', required: true },
      { name: 'fe_react', type: 'radio', label: 'Have you built any React projects?', options: ['Yes', 'No'], required: true },
      { name: 'fe_hooks', type: 'radio', label: 'Do you understand React Hooks and API integration?', options: ['Yes', 'No'], required: true },
      { name: 'fe_next', type: 'radio', label: 'Have you used Next.js App Router?', options: ['Yes', 'No'], required: true, full: true },
      { name: 'fe_link', type: 'url', label: 'Share your best frontend project link.', placeholder: 'https://github.com/... or https://your-demo.vercel.app', required: false, full: true },
      { name: 'fe_resp', type: 'textarea', label: 'How do you make a website responsive?', required: true, full: true },
      { name: 'fe_debug', type: 'textarea', label: 'How would you debug a React component that is not rendering?', required: true, full: true },
    ],
    backend: [
      { name: 'be_tech', type: 'checkboxes', label: 'Which technologies do you know?', options: ['Node.js', 'Express.js', 'JavaScript', 'TypeScript', 'REST API', 'PostgreSQL', 'MongoDB'], allowOther: true, required: true, full: true },
      { name: 'be_node', type: 'scale', label: 'Rate your Node.js skills (1–5).', required: true, full: true },
      { name: 'be_rest', type: 'radio', label: 'Have you developed REST APIs?', options: ['Yes', 'No'], required: true },
      { name: 'be_auth', type: 'radio', label: 'Have you implemented authentication?', options: ['Yes', 'No'], required: true },
      { name: 'be_db', type: 'checkboxes', label: 'Which databases have you used?', options: ['PostgreSQL', 'MySQL', 'MongoDB', 'SQLite', 'Firebase / Firestore', 'None yet'], allowOther: true, required: true, full: true },
      { name: 'be_sql', type: 'textarea', label: 'Explain the difference between SQL and NoSQL.', required: true, full: true },
      { name: 'be_link', type: 'url', label: 'Share your backend project or GitHub link.', placeholder: 'https://github.com/...', required: false, full: true },
      { name: 'be_err', type: 'textarea', label: 'How do you handle API errors and input validation?', required: true, full: true },
      { name: 'be_sec', type: 'textarea', label: 'How would you protect passwords and API keys?', required: true, full: true },
    ],
    fullstack: [
      { name: 'fs_fe', type: 'checkboxes', label: 'Which frontend technologies do you know?', options: ['HTML', 'CSS', 'JavaScript', 'React.js', 'Next.js', 'TypeScript', 'Tailwind CSS', 'None yet'], allowOther: true, required: true, full: true },
      { name: 'fs_be', type: 'checkboxes', label: 'Which backend technologies do you know?', options: ['Node.js', 'Express.js', 'Python (Django / FastAPI / Flask)', 'PHP / Laravel', 'REST API', 'GraphQL', 'None yet'], allowOther: true, required: true, full: true },
      { name: 'fs_db', type: 'checkboxes', label: 'Which databases have you used?', options: ['PostgreSQL', 'MySQL', 'MongoDB', 'SQLite', 'Firebase / Firestore', 'None yet'], allowOther: true, required: true, full: true },
      { name: 'fs_app', type: 'radio', label: 'Have you developed a complete full-stack application?', options: ['Yes', 'No'], required: true },
      { name: 'fs_api', type: 'radio', label: 'Have you integrated frontend with backend APIs?', options: ['Yes', 'No'], required: true },
      { name: 'fs_auth', type: 'radio', label: 'Have you implemented authentication?', options: ['Yes', 'No'], required: true, full: true },
      { name: 'fs_link', type: 'url', label: 'Share your best full-stack project link.', placeholder: 'https://your-app.com or https://github.com/...', required: false, full: true },
      { name: 'fs_flow', type: 'textarea', label: 'Explain how data moves from a frontend form to a database.', required: true, full: true },
      { name: 'fs_chal', type: 'textarea', label: 'Describe one technical challenge you solved.', required: true, full: true },
    ],
    uiux: [
      { name: 'ux_tools', type: 'checkboxes', label: 'Which design tools do you know?', options: ['Figma', 'Adobe XD', 'Photoshop', 'Illustrator', 'Canva'], allowOther: true, required: true, full: true },
      { name: 'ux_figma', type: 'scale', label: 'Rate your Figma skills (1–5).', required: true, full: true },
      { name: 'ux_wire', type: 'radio', label: 'Have you created wireframes?', options: ['Yes', 'No'], required: true },
      { name: 'ux_proto', type: 'radio', label: 'Have you created interactive prototypes?', options: ['Yes', 'No'], required: true },
      { name: 'ux_resp', type: 'radio', label: 'Do you understand responsive design principles?', options: ['Yes', 'No'], required: true, full: true },
      { name: 'ux_link', type: 'url', label: 'Share your portfolio or Figma project link.', placeholder: 'https://figma.com/... or https://behance.net/...', required: false, full: true },
      { name: 'ux_friendly', type: 'textarea', label: 'What makes an interface user-friendly?', required: true, full: true },
      { name: 'ux_diff', type: 'textarea', label: 'Explain the difference between UI and UX.', required: true, full: true },
      { name: 'ux_fb', type: 'textarea', label: 'How do you use user feedback to improve a design?', required: true, full: true },
    ],
    graphic: [
      { name: 'gd_tools', type: 'checkboxes', label: 'Which tools do you use?', options: ['Photoshop', 'Illustrator', 'Canva', 'Figma', 'Adobe Express'], allowOther: true, required: true, full: true },
      { name: 'gd_skill', type: 'scale', label: 'Rate your graphic design skills (1–5).', required: true, full: true },
      { name: 'gd_social', type: 'radio', label: 'Have you designed social media posts or banners?', options: ['Yes', 'No'], required: true },
      { name: 'gd_brand', type: 'radio', label: 'Have you worked on brand identity or logo design?', options: ['Yes', 'No'], required: true },
      { name: 'gd_typo', type: 'radio', label: 'Do you understand typography and colour theory?', options: ['Yes', 'No'], required: true, full: true },
      { name: 'gd_link', type: 'url', label: 'Share your portfolio link.', placeholder: 'https://behance.net/... or https://drive.google.com/...', required: false, full: true },
      { name: 'gd_consist', type: 'textarea', label: 'How do you maintain consistent branding across social media platforms?', required: true, full: true },
      { name: 'gd_rev', type: 'textarea', label: 'How do you handle design revisions?', required: true, full: true },
      { name: 'gd_proj', type: 'textarea', label: 'Describe one creative design project.', required: true, full: true },
    ],
  };

  function getAvailabilityQuestions() {
    const dur = state.settings.internshipDuration || '16 weeks';
    return [
      { name: 'av_hours', type: 'radio', label: 'How many hours can you commit weekly?', options: ['3–5 hours', '6–8 hours', '9–12 hours', '12+ hours'], required: true, full: true },
      { name: 'av_meetings', type: 'radio', label: 'Are you available for regular online team meetings?', options: ['Yes', 'No'], required: true },
      { name: 'av_duration', type: 'radio', label: `Can you commit to the proposed ${dur} internship?`, options: ['Yes', 'No'], required: true },
      { name: 'av_remote', type: 'radio', label: 'Are you comfortable working remotely?', options: ['Yes', 'No'], required: true },
      { name: 'av_start', type: 'date', label: 'Earliest available start date', required: false },
      { name: 'av_sched', type: 'checkboxes', label: 'What is your preferred working schedule?', options: ['Weekday mornings', 'Weekday afternoons', 'Weekday evenings', 'Weekends', 'Flexible schedule'], allowOther: true, required: true, full: true },
      { name: 'av_why', type: 'textarea', label: 'Why do you want to join M-Square Devs?', required: true, full: true },
      { name: 'av_skills', type: 'textarea', label: 'What skills do you want to develop?', required: true, full: true },
      { name: 'av_dead', type: 'textarea', label: 'How do you handle deadlines and teamwork?', required: true, full: true },
      { name: 'av_unknown', type: 'textarea', label: 'What would you do if assigned a task you do not know how to complete?', required: true, full: true },
    ];
  }

  // Academic Dual vs Tri semester helpers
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
    user: null,
    // Auth UI
    authTab: 'login', // login | register | verify
    resendCooldown: 0,
    // Form state
    step: 0,
    maxReached: 0,
    roleId: '',
    academicSystem: 'dual', // 'dual' | 'tri'
    values: {},
    otherTexts: {},
    declarations: DECLARATIONS.map(() => false),
    comments: '',
    cvFile: null,
    submittedReceipt: null,
    // Dashboards
    hrFilters: { search: '', role: '', status: '' },
    adminTab: 'overview',
    selectedAdminRoleId: 'frontend',
  };

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function showToast(msg, ms = 3000) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), ms);
  }

  async function api(url, opts = {}) {
    const isFormData = opts.body instanceof FormData;
    const headers = isFormData ? {} : { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...opts,
      headers,
      body: isFormData || typeof opts.body === 'string' || !opts.body ? opts.body : JSON.stringify(opts.body),
    });
    const data = await res.json().catch(() => ({}));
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

  // Modal helpers
  function openModal(title, sub, bodyHtml) {
    document.getElementById('app-modal-title').textContent = title;
    document.getElementById('app-modal-sub').textContent = sub || '';
    document.getElementById('app-modal-body').innerHTML = bodyHtml;
    document.getElementById('app-modal').classList.add('open');
  }
  function closeModal() {
    document.getElementById('app-modal').classList.remove('open');
  }

  // ---------------------------------------------------------------------------
  // Shell & Navigation Sync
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
    sup.href = `mailto:${s.supportEmail || 'm2devs.support@gmail.com'}`;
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

    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.nav === state.view);
    });
  }

  function navigate(view) {
    // Route guards on client (server also enforces strict 401/403!)
    if (view === 'hr' && !(state.user && (state.user.role === 'hr' || state.user.role === 'admin'))) {
      showToast('HR Dashboard access is restricted to Admins and authorized HR staff.');
      view = state.user ? 'apply' : 'auth';
    }
    if (view === 'admin' && !(state.user && state.user.role === 'admin')) {
      showToast('Admin Panel is restricted to Administrators.');
      view = state.user ? 'apply' : 'auth';
    }
    if (view === 'my' && !state.user) {
      view = 'auth';
    }

    state.view = view;
    document.getElementById('main-nav').classList.remove('open');
    document.getElementById('mobile-menu-btn').setAttribute('aria-expanded', 'false');
    document.querySelectorAll('.view-section').forEach((el) => (el.hidden = true));
    document.getElementById(`view-${view}`).hidden = false;
    window.location.hash = view;
    syncShell();
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (view === 'apply') renderApplyView();
    if (view === 'about') renderAboutView();
    if (view === 'auth') renderAuthView();
    if (view === 'my') renderMyApplicationsView();
    if (view === 'hr') renderHrView();
    if (view === 'admin') renderAdminView();
  }

  async function handleLogout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    state.user = null;
    showToast('Signed out successfully');
    navigate('apply');
  }

  // ---------------------------------------------------------------------------
  // Shared Field Renderer
  // ---------------------------------------------------------------------------
  function renderField(f) {
    const val = state.values[f.name];
    const req = f.required ? '<span class="req">*</span>' : '<span class="opt">(Optional)</span>';
    const full = f.full ? 'field-full' : '';
    const help = f.help ? `<p class="field-help">${esc(f.help)}</p>` : '';

    if (['text', 'email', 'tel', 'url', 'date'].includes(f.type)) {
      return `
        <div class="field-group ${full}" data-field="${esc(f.name)}">
          <label class="field-label" for="f-${esc(f.name)}">${esc(f.label)} ${req}</label>
          ${help}
          <input id="f-${esc(f.name)}" name="${esc(f.name)}" type="${esc(f.type)}" class="input"
            placeholder="${esc(f.placeholder || '')}" value="${esc(val || '')}" ${f.readonly ? 'readonly' : ''} />
          <span class="field-error"></span>
        </div>`;
    }
    if (f.type === 'textarea') {
      return `
        <div class="field-group ${full}" data-field="${esc(f.name)}">
          <label class="field-label" for="f-${esc(f.name)}">${esc(f.label)} ${req}</label>
          ${help}
          <textarea id="f-${esc(f.name)}" name="${esc(f.name)}" class="textarea" placeholder="${esc(f.placeholder || 'Write your answer clearly...')}">${esc(val || '')}</textarea>
          <span class="field-error"></span>
        </div>`;
    }
    if (f.type === 'select') {
      return `
        <div class="field-group ${full}" data-field="${esc(f.name)}">
          <label class="field-label" for="f-${esc(f.name)}">${esc(f.label)} ${req}</label>
          ${help}
          <select id="f-${esc(f.name)}" name="${esc(f.name)}" class="select">
            <option value="">— Select —</option>
            ${f.options.map((o) => `<option value="${esc(o)}" ${val === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
          </select>
          <span class="field-error"></span>
        </div>`;
    }
    if (f.type === 'radio') {
      return `
        <fieldset class="field-group ${full}" data-field="${esc(f.name)}" style="border:0;margin:0;padding:0;">
          <legend class="field-label">${esc(f.label)} ${req}</legend>
          ${help}
          <div class="choice-grid">
            ${f.options
              .map(
                (o) => `<label class="chip radio ${val === o ? 'selected' : ''}">
                  <input type="radio" name="${esc(f.name)}" value="${esc(o)}" ${val === o ? 'checked' : ''} />
                  <span class="chip-dot"></span><span>${esc(o)}</span>
                </label>`
              )
              .join('')}
          </div>
          <span class="field-error"></span>
        </fieldset>`;
    }
    if (f.type === 'checkboxes') {
      const arr = Array.isArray(val) ? val : [];
      const hasOther = arr.includes('Other');
      return `
        <fieldset class="field-group ${full}" data-field="${esc(f.name)}" style="border:0;margin:0;padding:0;">
          <legend class="field-label">${esc(f.label)} ${req}</legend>
          ${help}
          <div class="choice-grid">
            ${f.options
              .map(
                (o) => `<label class="chip ${arr.includes(o) ? 'selected' : ''}">
                  <input type="checkbox" name="${esc(f.name)}" value="${esc(o)}" ${arr.includes(o) ? 'checked' : ''} />
                  <span class="chip-dot"></span><span>${esc(o)}</span>
                </label>`
              )
              .join('')}
            ${
              f.allowOther
                ? `<label class="chip ${hasOther ? 'selected' : ''}">
                    <input type="checkbox" name="${esc(f.name)}" value="Other" ${hasOther ? 'checked' : ''} />
                    <span class="chip-dot"></span><span>Other</span>
                  </label>`
                : ''
            }
          </div>
          ${
            f.allowOther
              ? `<div id="other-wrap-${esc(f.name)}" style="margin-top:8px;${hasOther ? '' : 'display:none;'}">
                  <input type="text" class="input" data-other-text="${esc(f.name)}" placeholder="Please specify..." value="${esc(state.otherTexts[f.name] || '')}" />
                </div>`
              : ''
          }
          <span class="field-error"></span>
        </fieldset>`;
    }
    if (f.type === 'scale') {
      return `
        <fieldset class="field-group ${full}" data-field="${esc(f.name)}" style="border:0;margin:0;padding:0;">
          <legend class="field-label">${esc(f.label)} ${req}</legend>
          <div class="scale-buttons">
            ${[1, 2, 3, 4, 5]
              .map(
                (n) => `<label class="scale-btn ${Number(val) === n ? 'selected' : ''}">
                  <input type="radio" name="${esc(f.name)}" value="${n}" ${Number(val) === n ? 'checked' : ''} />${n}
                </label>`
              )
              .join('')}
          </div>
          <div class="scale-labels"><span>1 — Beginner</span><span>5 — Advanced</span></div>
          <span class="field-error"></span>
        </fieldset>`;
    }
    return '';
  }

  // ---------------------------------------------------------------------------
  // VIEW 1: Full-Screen Application Portal
  // ---------------------------------------------------------------------------
  function renderApplyView() {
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
                <div class="detail-cell"><small>Position Applied</small><div><strong>${esc(rec.positionTitle)}</strong></div></div>
                <div class="detail-cell"><small>Academic System</small><div>${esc(rec.academicSystemLabel)}</div></div>
                <div class="detail-cell"><small>CV Uploaded</small><div>${esc(rec.cvFileName)} (${formatBytes(rec.cvFileSize)})</div></div>
              </div>
              <div class="callout ${rec.emailSent ? 'callout-ok' : 'callout-warn'}">
                A confirmation email with the <strong>${esc(rec.positionTitle)}</strong> requirements ${rec.emailSent ? `was sent directly to <strong>${esc(rec.email)}</strong> from <strong>${esc(s.supportEmail)}</strong>.` : `could not be sent to <strong>${esc(rec.email)}</strong>. Please contact <a href="mailto:${esc(s.supportEmail)}">${esc(s.supportEmail)}</a>.`}
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;">
                <button type="button" class="btn btn-primary" id="btn-go-my">View My Applications</button>
                <button type="button" class="btn btn-secondary" id="btn-new-app">Apply for Another Role</button>
              </div>
            </div>
          </div>
        </div>`;
      document.getElementById('btn-go-my').addEventListener('click', () => navigate('my'));
      document.getElementById('btn-new-app').addEventListener('click', () => {
        resetDraft();
        renderApplyView();
      });
      return;
    }

    const activeRole = state.roles.find((r) => r.id === state.roleId);
    const pct = Math.round(((state.step + 1) / 5) * 100);
    const stepTitles = ['Personal Information', 'Position Selection', activeRole ? `${activeRole.sectionCode}: ${activeRole.title}` : 'Role Assessment', 'Availability & Commitment', 'CV Upload & Declaration'];

    let authCardHtml = '';
    if (!state.user) {
      authCardHtml = `
        <div class="auth-status-card warn">
          <strong>Sign In Required to Submit</strong>
          Create an account and verify your email with a 6-digit code to submit your application.
          <button type="button" class="btn btn-primary btn-sm" style="width:100%;margin-top:9px;" id="side-auth-btn">Sign In / Register</button>
        </div>`;
    } else if (!state.user.verified) {
      authCardHtml = `
        <div class="auth-status-card warn">
          <strong>Email Not Verified</strong>
          Verify <b>${esc(state.user.email)}</b> with the 6-digit code before submitting.
          <button type="button" class="btn btn-primary btn-sm" style="width:100%;margin-top:9px;" id="side-verify-btn">Enter 6-Digit Code</button>
        </div>`;
    } else {
      authCardHtml = `
        <div class="auth-status-card ok">
          <strong>✓ Verified Applicant</strong>
          Signed in as ${esc(state.user.email)}
        </div>`;
    }

    const formContent = buildStepCardHtml();

    container.innerHTML = `
      <div class="hero-full">
        <div class="hero-inner">
          <div class="hero-banner-frame">
            <img src="assets/official-banner.jpg" alt="M-Square Devs Official Banner" />
          </div>
          <div class="hero-info">
            <span class="hero-badge ${s.applicationsOpen ? '' : 'closed'}">
              ${s.applicationsOpen ? '● Applications Open — 2026 Cohort' : '● Applications Currently Closed'}
            </span>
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
        ${!s.applicationsOpen ? `<div class="callout callout-error"><strong>Applications are currently closed.</strong> You can still explore role specifications in the <a href="#about" data-nav="about">About &amp; Roles</a> page or contact <a href="mailto:${esc(s.officialEmail)}">${esc(s.officialEmail)}</a>.</div>` : ''}
        <div class="apply-layout">
          <aside class="apply-sidebar">
            <div class="sidebar-progress-top">
              <span>Step ${state.step + 1} of 5</span>
              <span>${pct}%</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
            <ol class="side-stepper">
              ${stepTitles
                .map(
                  (t, i) => `
                  <li class="side-step ${i === state.step ? 'active' : i <= state.maxReached ? 'done' : ''}" data-step="${i}">
                    <span class="side-step-num">${i < state.step ? '✓' : i + 1}</span>
                    <span>${esc(t)}</span>
                  </li>`
                )
                .join('')}
            </ol>
            ${authCardHtml}
            <button type="button" class="btn btn-secondary btn-sm" style="width:100%;margin-top:10px;" id="side-about-roles-btn">View Role Specifications</button>
          </aside>

          <form id="app-step-form" novalidate>${formContent}</form>
        </div>
      </div>`;

    document.getElementById('side-auth-btn')?.addEventListener('click', () => {
      state.authTab = 'login';
      navigate('auth');
    });
    document.getElementById('side-verify-btn')?.addEventListener('click', () => {
      state.authTab = 'verify';
      navigate('auth');
    });
    document.getElementById('side-about-roles-btn')?.addEventListener('click', () => navigate('about'));
    container.querySelectorAll('.side-step').forEach((li) => {
      li.addEventListener('click', () => {
        const target = Number(li.dataset.step);
        if (target < state.step || (target <= state.maxReached && (target < 2 || state.roleId))) {
          state.step = target;
          saveDraft();
          renderApplyView();
        }
      });
    });

    bindApplyFormEvents();
  }

  function buildStepCardHtml() {
    let eyebrow = '';
    let title = '';
    let desc = '';
    let body = '';
    let nextLbl = 'Continue';

    if (state.step === 0) {
      eyebrow = 'Section 1 of 5';
      title = 'Personal Information';
      desc = 'Tell us about yourself and your academic background.';
      const personalFields = [
        { name: 'fullName', type: 'text', label: 'Full Name', placeholder: 'e.g., Ayesha Rahman', required: true },
        { name: 'email', type: 'email', label: 'Email Address', placeholder: 'name@example.com', required: true, readonly: Boolean(state.user?.verified) },
        { name: 'phone', type: 'tel', label: 'Phone Number / WhatsApp', placeholder: '+880 1XXX-XXXXXX', required: true },
        { name: 'location', type: 'text', label: 'Current Location', placeholder: 'City, Country', required: true },
        { name: 'university', type: 'text', label: 'University / Institution', placeholder: 'Full name of institution', required: true },
        { name: 'department', type: 'text', label: 'Department', placeholder: 'e.g., CSE, SWE, Graphic Design', required: true },
      ];
      const profileFields = [
        { name: 'linkedinUrl', type: 'url', label: 'LinkedIn Profile URL', placeholder: 'https://linkedin.com/in/yourname', required: false },
        { name: 'githubUrl', type: 'url', label: 'GitHub Profile URL', placeholder: 'https://github.com/yourusername', required: false },
        { name: 'portfolioUrl', type: 'url', label: 'Portfolio URL (if available)', placeholder: 'https://yourportfolio.com', required: false },
        {
          name: 'referralSource',
          type: 'select',
          label: 'How did you hear about us?',
          options: ['LinkedIn', 'Facebook / Social Media', 'University / Campus Group', 'Friend / Referral', 'M-Square Devs Website', 'Job Board', 'Other'],
          required: false,
        },
      ];

      const isTri = state.academicSystem === 'tri';
      const yearOptions = ['1st Year', '2nd Year', '3rd Year', '4th Year', 'Fresh Graduate', 'Master’s Student', 'Self-Taught / Other'];
      const semOptions = getSemesterOptions(state.academicSystem, state.values.studyYear);

      body = `
        <div class="field-grid">
          ${personalFields.map(renderField).join('')}

          <div class="academic-box">
            <div class="academic-box-head">
              <span class="academic-box-title">Academic System (Year &amp; Semester Calculation) <span class="req">*</span></span>
              <span class="academic-hint">${isTri ? 'Tri-Semester: 1–12 Semesters • 1–4 Years' : 'Dual / Bi-Semester: 1–8 Semesters • 1–4 Years'}</span>
            </div>
            <div class="segmented-toggle">
              <label class="seg-option ${!isTri ? 'selected' : ''}">
                <input type="radio" name="academicSystem" value="dual" ${!isTri ? 'checked' : ''} />
                <div><strong>Dual (Bi-Semester)</strong><small>2 semesters per year (1–8 total)</small></div>
              </label>
              <label class="seg-option ${isTri ? 'selected' : ''}">
                <input type="radio" name="academicSystem" value="tri" ${isTri ? 'checked' : ''} />
                <div><strong>Tri-Semester</strong><small>3 semesters per year (1–12 total)</small></div>
              </label>
            </div>
            <div class="field-grid">
              <div class="field-group" data-field="studyYear">
                <label class="field-label" for="f-studyYear">Current Study Year <span class="req">*</span></label>
                <select id="f-studyYear" name="studyYear" class="select">
                  <option value="">— Select Year —</option>
                  ${yearOptions.map((y) => `<option value="${esc(y)}" ${state.values.studyYear === y ? 'selected' : ''}>${esc(y)}</option>`).join('')}
                </select>
                <span class="field-error"></span>
              </div>
              <div class="field-group" data-field="semester">
                <label class="field-label" for="f-semester">Current Semester ${['1st Year', '2nd Year', '3rd Year', '4th Year'].includes(state.values.studyYear) ? '<span class="req">*</span>' : '<span class="opt">(Optional for Graduates)</span>'}</label>
                <select id="f-semester" name="semester" class="select">
                  <option value="">— ${isTri ? 'Select Semester (1–12)' : 'Select Semester (1–8)'} —</option>
                  ${semOptions.map((sm) => `<option value="${esc(sm)}" ${state.values.semester === sm ? 'selected' : ''}>${esc(sm)}</option>`).join('')}
                </select>
                <span class="field-error"></span>
              </div>
            </div>
          </div>

          ${profileFields.map(renderField).join('')}
        </div>`;
      nextLbl = 'Next: Choose Position';
    } else if (state.step === 1) {
      eyebrow = 'Section 2 of 5';
      title = 'Internship Position Selection';
      desc = 'Select one role below — you will automatically be routed to its role-specific assessment.';
      body = `
        <div class="field-group" data-field="roleId">
          <div class="role-grid">
            ${state.roles
              .map((r) => {
                const selected = state.roleId === r.id;
                return `
                  <label class="role-card ${selected ? 'selected' : ''} ${r.open ? '' : 'closed'}" data-role-card="${esc(r.id)}">
                    <input type="radio" name="position" value="${esc(r.id)}" ${selected ? 'checked' : ''} ${r.open ? '' : 'disabled'} />
                    <span class="role-icon">${ROLE_ICONS[r.id] || ''}</span>
                    <span style="flex:1;min-width:0;">
                      <span class="role-title">${esc(r.title)}</span>
                      <span class="role-desc">${esc(r.shortDesc)}</span>
                      <span class="role-meta-row">
                        <span class="badge ${r.open ? 'badge-open' : 'badge-closed'}">${r.open ? 'Open' : 'Closed'}</span>
                        <span class="badge badge-indigo">Section ${esc(r.sectionCode)}</span>
                        <button type="button" class="btn btn-secondary btn-sm" data-preview-role="${esc(r.id)}" style="margin-left:auto;">Specs</button>
                      </span>
                    </span>
                  </label>`;
              })
              .join('')}
          </div>
          <span class="field-error"></span>
        </div>`;
      const activeRole = state.roles.find((r) => r.id === state.roleId);
      nextLbl = activeRole ? `Continue to Section ${activeRole.sectionCode}` : 'Next: Role Questions';
    } else if (state.step === 2) {
      const role = state.roles.find((r) => r.id === state.roleId) || state.roles[0];
      eyebrow = `Section ${role.sectionCode} • Role Assessment`;
      title = role.title;
      desc = role.shortDesc;
      body = `<div class="field-grid">${(ROLE_QUESTIONS[role.id] || []).map(renderField).join('')}</div>`;
      nextLbl = 'Next: Availability';
    } else if (state.step === 3) {
      eyebrow = 'Section 4 of 5 • All Applicants';
      title = 'Availability & Commitment';
      desc = `Confirm your weekly availability and teamwork mindset for this ${state.settings.internshipDuration} remote, unpaid internship.`;
      body = `<div class="field-grid">${getAvailabilityQuestions().map(renderField).join('')}</div>`;
      nextLbl = 'Next: CV & Declaration';
    } else if (state.step === 4) {
      eyebrow = 'Section 5 of 5 • Final Step';
      title = 'CV Upload & Declaration';
      desc = `Upload your updated PDF CV (max ${MAX_PDF_MB} MB) and confirm all 5 declarations to submit.`;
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
              <p class="field-help" style="margin-top:4px;">Verified server-side (PDF format &amp; magic bytes check)</p>
            </div>
            ${
              state.cvFile
                ? `<div class="file-preview">
                    <div><strong style="color:#091530;">${esc(state.cvFile.name)}</strong> <span class="badge badge-open">${formatBytes(state.cvFile.size)}</span></div>
                    <button type="button" class="btn btn-danger btn-sm" id="remove-cv-btn">Remove</button>
                  </div>`
                : ''
            }
            <span class="field-error"></span>
          </div>

          <div class="field-group field-full" data-field="declarations">
            <div class="decl-box">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span class="field-label">Applicant Declaration <span class="req">*</span></span>
                <span class="badge ${checkedCount === 5 ? 'badge-open' : 'badge-slate'}" id="decl-count">${checkedCount}/5 confirmed</span>
              </div>
              <div class="decl-list">
                ${DECLARATIONS.map(
                  (d, i) => `
                  <label class="decl-item ${state.declarations[i] ? 'checked' : ''}">
                    <input type="checkbox" data-decl="${i}" ${state.declarations[i] ? 'checked' : ''} />
                    <span>${esc(d)}</span>
                  </label>`
                ).join('')}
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
        <div class="section-header">
          <span class="section-eyebrow">${esc(eyebrow)}</span>
          <h2 class="section-title">${esc(title)}</h2>
          <p class="section-desc">${esc(desc)}</p>
        </div>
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

    // Academic system Dual/Tri toggle
    form.querySelectorAll('input[name="academicSystem"]').forEach((r) => {
      r.addEventListener('change', () => {
        state.academicSystem = r.value === 'tri' ? 'tri' : 'dual';
        state.values.semester = '';
        saveDraft();
        renderApplyView();
      });
    });

    const yearSel = form.querySelector('#f-studyYear');
    if (yearSel) {
      yearSel.addEventListener('change', () => {
        state.values.studyYear = yearSel.value;
        state.values.semester = '';
        saveDraft();
        renderApplyView();
      });
    }

    const semSel = form.querySelector('#f-semester');
    if (semSel) {
      semSel.addEventListener('change', () => {
        state.values.semester = semSel.value;
        if (semSel.value && !state.values.studyYear) {
          state.values.studyYear = inferYearFromSemester(state.academicSystem, semSel.value);
        }
        saveDraft();
      });
    }

    form.querySelectorAll('input[type="text"], input[type="email"], input[type="tel"], input[type="url"], input[type="date"], textarea, select').forEach((el) => {
      if (el.id === 'f-studyYear' || el.id === 'f-semester') return;
      if (el.dataset.otherText) {
        el.addEventListener('input', () => {
          state.otherTexts[el.dataset.otherText] = el.value;
          saveDraft();
        });
        return;
      }
      if (el.id === 'f-comments') {
        el.addEventListener('input', () => {
          state.comments = el.value;
          saveDraft();
        });
        return;
      }
      el.addEventListener('input', () => {
        state.values[el.name] = el.value;
        clearErr(form, el.name);
        saveDraft();
      });
    });

    // Role cards + Spec modal preview button inside card
    form.querySelectorAll('[data-preview-role]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openRoleSpecModal(btn.dataset.previewRole);
      });
    });

    form.querySelectorAll('input[name="position"]').forEach((r) => {
      r.addEventListener('change', () => {
        state.roleId = r.value;
        saveDraft();
        renderApplyView();
      });
    });

    // Radio chips & scale
    form.querySelectorAll('input[type="radio"]').forEach((r) => {
      if (r.name === 'position' || r.name === 'academicSystem') return;
      r.addEventListener('change', () => {
        state.values[r.name] = r.value;
        const grp = form.querySelector(`[data-field="${r.name}"]`);
        grp?.querySelectorAll('.chip, .scale-btn').forEach((lbl) => lbl.classList.toggle('selected', lbl.querySelector('input')?.checked));
        clearErr(form, r.name);
        saveDraft();
      });
    });

    // Checkboxes
    form.querySelectorAll('input[type="checkbox"][name]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const vals = Array.from(form.querySelectorAll(`input[type="checkbox"][name="${cb.name}"]:checked`)).map((x) => x.value);
        state.values[cb.name] = vals;
        cb.closest('.chip')?.classList.toggle('selected', cb.checked);
        const ow = document.getElementById(`other-wrap-${cb.name}`);
        if (ow) ow.style.display = vals.includes('Other') ? 'block' : 'none';
        clearErr(form, cb.name);
        saveDraft();
      });
    });

    // Declarations
    form.querySelectorAll('input[data-decl]').forEach((cb) => {
      cb.addEventListener('change', () => {
        state.declarations[Number(cb.dataset.decl)] = cb.checked;
        cb.closest('.decl-item')?.classList.toggle('checked', cb.checked);
        const c = state.declarations.filter(Boolean).length;
        const badge = document.getElementById('decl-count');
        if (badge) {
          badge.textContent = `${c}/5 confirmed`;
          badge.className = `badge ${c === 5 ? 'badge-open' : 'badge-slate'}`;
        }
        if (c === 5) clearErr(form, 'declarations');
        saveDraft();
      });
    });

    // File upload
    const fi = document.getElementById('cv-file-input');
    const uz = document.getElementById('upload-zone');
    if (fi && uz) {
      fi.addEventListener('change', () => {
        if (fi.files?.[0]) acceptCv(form, fi.files[0]);
      });
      ['dragenter', 'dragover'].forEach((ev) => uz.addEventListener(ev, (e) => { e.preventDefault(); uz.classList.add('dragover'); }));
      ['dragleave', 'drop'].forEach((ev) => uz.addEventListener(ev, (e) => { e.preventDefault(); uz.classList.remove('dragover'); }));
      uz.addEventListener('drop', (e) => {
        const f = e.dataTransfer?.files?.[0];
        if (f) acceptCv(form, f);
      });
    }
    document.getElementById('remove-cv-btn')?.addEventListener('click', () => {
      state.cvFile = null;
      renderApplyView();
    });

    document.getElementById('btn-prev')?.addEventListener('click', () => {
      state.step = Math.max(0, state.step - 1);
      saveDraft();
      renderApplyView();
    });
    document.getElementById('btn-clear')?.addEventListener('click', () => {
      if (confirm('Clear draft and reset the form?')) {
        resetDraft();
        renderApplyView();
      }
    });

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
      await submitApplication(form);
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
      clearErr(form, f.name);
      const val = state.values[f.name];
      if (f.type === 'checkboxes') {
        const arr = Array.isArray(val) ? val : [];
        if (f.required && !arr.length) {
          setErr(form, f.name, 'Please select at least one option.');
          bad = bad || f.name;
        } else if (arr.includes('Other') && !(state.otherTexts[f.name] || '').trim()) {
          setErr(form, f.name, 'Please specify your Other selection.');
          bad = bad || f.name;
        }
        continue;
      }
      const str = String(val ?? '').trim();
      if (f.required && !str) {
        setErr(form, f.name, 'This field is required.');
        bad = bad || f.name;
        continue;
      }
      if (!str) continue;
      if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(str)) {
        setErr(form, f.name, 'Enter a valid email address.');
        bad = bad || f.name;
      }
      if (f.type === 'url') {
        try {
          const u = new URL(str);
          if (!/^https?:$/.test(u.protocol)) throw new Error();
        } catch {
          setErr(form, f.name, 'Enter a valid URL starting with https://');
          bad = bad || f.name;
        }
      }
    }
    if (bad) form.querySelector(`[data-field="${bad}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return !bad;
  }

  function validateStep(form) {
    if (state.step === 0) {
      const ok = validateFieldList(form, [
        { name: 'fullName', type: 'text', required: true },
        { name: 'email', type: 'email', required: true },
        { name: 'phone', type: 'tel', required: true },
        { name: 'location', type: 'text', required: true },
        { name: 'university', type: 'text', required: true },
        { name: 'department', type: 'text', required: true },
        { name: 'studyYear', type: 'select', required: true },
        { name: 'linkedinUrl', type: 'url', required: false },
        { name: 'githubUrl', type: 'url', required: false },
        { name: 'portfolioUrl', type: 'url', required: false },
      ]);
      const needsSem = ['1st Year', '2nd Year', '3rd Year', '4th Year'].includes(state.values.studyYear);
      if (needsSem && !state.values.semester) {
        setErr(form, 'semester', 'Please select your current semester.');
        return false;
      }
      return ok;
    }
    if (state.step === 1) {
      if (!state.roleId) {
        setErr(form, 'roleId', 'Please select one internship position.');
        return false;
      }
      return true;
    }
    if (state.step === 2) return validateFieldList(form, ROLE_QUESTIONS[state.roleId] || []);
    if (state.step === 3) return validateFieldList(form, getAvailabilityQuestions());
    if (state.step === 4) {
      let ok = true;
      if (!state.cvFile) {
        setErr(form, 'cvFile', `Please upload your PDF CV/Resume (max ${MAX_PDF_MB} MB).`);
        ok = false;
      }
      if (!state.declarations.every(Boolean)) {
        setErr(form, 'declarations', 'Please confirm all 5 declaration statements.');
        ok = false;
      }
      return ok;
    }
    return true;
  }

  async function submitApplication(form) {
    if (!state.settings.applicationsOpen) {
      showToast('Applications are currently closed.');
      return;
    }
    if (!state.user) {
      showToast('Please sign in and verify your email to submit your application.');
      state.authTab = 'login';
      navigate('auth');
      return;
    }
    if (!state.user.verified) {
      showToast('Please verify your email with the 6-digit code first.');
      state.authTab = 'verify';
      navigate('auth');
      return;
    }

    const btn = document.getElementById('btn-next');
    btn.disabled = true;
    btn.textContent = 'Submitting...';

    const answers = {};
    [...(ROLE_QUESTIONS[state.roleId] || []), ...getAvailabilityQuestions()].forEach((q) => {
      const v = state.values[q.name];
      answers[q.label] = Array.isArray(v)
        ? v.map((x) => (x === 'Other' && state.otherTexts[q.name] ? `Other: ${state.otherTexts[q.name]}` : x)).join(', ')
        : String(v ?? '').trim();
    });

    const payload = {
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
      answers,
    };

    const fd = new FormData();
    fd.append('cv', state.cvFile);
    fd.append('payload', JSON.stringify(payload));

    try {
      const data = await api('/api/applications', { method: 'POST', body: fd });
      state.submittedReceipt = { ...data.application, emailSent: data.emailSent };
      localStorage.removeItem(DRAFT_KEY);
      showToast(data.emailSent ? 'Application submitted and confirmation email sent.' : 'Application saved, but confirmation email could not be sent.');
      renderApplyView();
    } catch (err) {
      showToast(err.message, 4500);
      btn.disabled = false;
      btn.textContent = 'Submit Application ✓';
    }
  }

  // ---------------------------------------------------------------------------
  // VIEW 2: About Page & Interactive Role Specifications
  // ---------------------------------------------------------------------------
  function renderAboutView() {
    const s = state.settings;
    const container = document.getElementById('view-about');
    container.innerHTML = `
      <div class="about-hero">
        <div class="about-hero-inner">
          <div>
            <span class="hero-badge">About ${esc(s.companyName)}</span>
            <h1 style="margin:0 0 12px;font-size:clamp(1.7rem,2.8vw,2.4rem);font-weight:800;">${esc(s.tagline)}</h1>
            <p style="margin:0 0 18px;font-size:0.97rem;color:#cbd5e1;line-height:1.68;">${esc(s.aboutSummary)}</p>
            <div style="display:flex;flex-wrap:wrap;gap:12px;">
              <button type="button" class="btn btn-primary" id="about-apply-btn">Start Your Application →</button>
              <a class="btn btn-secondary" style="background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.22);color:#fff;" href="mailto:${esc(s.officialEmail)}">Official Contact: ${esc(s.officialEmail)}</a>
            </div>
          </div>
          <div class="hero-banner-frame">
            <img src="assets/official-banner.jpg" alt="M-Square Devs Official Banner" />
          </div>
        </div>
      </div>

      <div class="container-fluid">
        <div class="about-mv-grid">
          <div class="mv-card">
            <h3>🎯 Our Mission</h3>
            <p>${esc(s.aboutMission)}</p>
          </div>
          <div class="mv-card">
            <h3>🚀 Our Vision</h3>
            <p>${esc(s.aboutVision)}</p>
          </div>
          <div class="mv-card">
            <h3>📬 Official Contact</h3>
            <p>For partnerships, official recruitment inquiries, and university collaborations:</p>
            <p style="margin-top:8px;"><a href="mailto:${esc(s.officialEmail)}" style="font-weight:800;font-size:0.95rem;">${esc(s.officialEmail)}</a></p>
            <p style="margin-top:6px;font-size:0.78rem;color:#64748b;">Location: ${esc(s.location)}</p>
          </div>
        </div>

        <section class="leadership-section" aria-labelledby="leadership-title">
          <div class="leadership-heading">
            <span class="leadership-eyebrow">A note from our leadership</span>
            <h2 id="leadership-title">Building the next generation, together.</h2>
            <p>Our leadership team shares a commitment to practical learning, thoughtful collaboration, and meaningful growth.</p>
          </div>
          <div class="leadership-grid">
            <article class="leadership-card leadership-card-chair">
              <div class="leadership-mark" aria-hidden="true">M²</div>
              <div class="leadership-quote-mark" aria-hidden="true">“</div>
              <blockquote>${esc(s.chairmanMessage || '')}</blockquote>
              <div class="leadership-person">
                <span class="leadership-avatar" aria-hidden="true">C</span>
                <div>
                  <strong>Company Chairman</strong>
                  <span>Founder &amp; CEO</span>
                </div>
              </div>
            </article>
            <article class="leadership-card leadership-card-md">
              <div class="leadership-mark" aria-hidden="true">M²</div>
              <div class="leadership-quote-mark" aria-hidden="true">“</div>
              <blockquote>${esc(s.managingDirectorMessage || '')}</blockquote>
              <div class="leadership-person">
                <span class="leadership-avatar" aria-hidden="true">V</span>
                <div>
                  <strong>Vice Chairman</strong>
                  <span>Co-Founder &amp; Managing Director</span>
                </div>
              </div>
            </article>
          </div>
        </section>

        <div class="dash-header" style="margin-top:10px;">
          <div>
            <h1>Internship Role Specifications</h1>
            <p>Click any role card to inspect full requirements, responsibilities, tools, and learning outcomes.</p>
          </div>
        </div>

        <div class="role-spec-grid">
          ${state.roles
            .map(
              (r) => `
              <article class="role-spec-card" data-open-role="${esc(r.id)}" tabindex="0" role="button" aria-label="View specifications for ${esc(r.title)}">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <div class="role-icon">${ROLE_ICONS[r.id] || ''}</div>
                  <span class="badge ${r.open ? 'badge-open' : 'badge-closed'}">${r.open ? 'Open' : 'Closed'}</span>
                </div>
                <h3>${esc(r.title)}</h3>
                <p>${esc(r.shortDesc)}</p>
                <div class="tool-tags">
                  ${(r.tools || []).slice(0, 4).map((t) => `<span class="tool-tag">${esc(t)}</span>`).join('')}
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;padding-top:6px;border-top:1px solid #f1f5f9;">
                  <span style="font-size:0.78rem;font-weight:700;color:#4f46e5;">Section ${esc(r.sectionCode)}</span>
                  <span style="font-size:0.83rem;font-weight:700;color:#2563eb;">View Full Details →</span>
                </div>
              </article>`
            )
            .join('')}
        </div>
      </div>`;

    document.getElementById('about-apply-btn').addEventListener('click', () => navigate('apply'));
    container.querySelectorAll('[data-open-role]').forEach((card) => {
      card.addEventListener('click', () => openRoleSpecModal(card.dataset.openRole));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openRoleSpecModal(card.dataset.openRole);
        }
      });
    });
  }

  function openRoleSpecModal(roleId) {
    const r = state.roles.find((x) => x.id === roleId);
    if (!r) return;
    const s = state.settings;
    const ul = (items) => `<ul style="margin:6px 0 14px;padding-left:20px;font-size:0.9rem;color:#334155;">${(items || []).map((x) => `<li style="margin-bottom:5px;">${esc(x)}</li>`).join('')}</ul>`;

    openModal(
      r.title,
      `Section ${r.sectionCode} • ${s.recruitmentType} • ${s.internshipDuration} • ${s.weeklyCommitment} • UNPAID`,
      `
        <p style="margin-top:0;font-size:0.94rem;color:#1e293b;">${esc(r.overview)}</p>
        <div class="callout callout-info"><strong>Note:</strong> ${esc(s.unpaidNotice)}</div>
        <h4 style="margin:12px 0 4px;color:#091530;">✅ Key Requirements</h4>${ul(r.requirements)}
        <h4 style="margin:12px 0 4px;color:#091530;">⭐ Preferred Skills (Optional)</h4>${ul(r.preferredSkills)}
        <h4 style="margin:12px 0 4px;color:#091530;">🛠 Core Responsibilities</h4>${ul(r.responsibilities)}
        <h4 style="margin:12px 0 6px;color:#091530;">🧰 Tools &amp; Technologies</h4>
        <div class="tool-tags" style="margin-bottom:14px;">${(r.tools || []).map((t) => `<span class="tool-tag">${esc(t)}</span>`).join('')}</div>
        <h4 style="margin:12px 0 4px;color:#091530;">🎓 Learning Outcomes</h4>${ul(r.outcomes)}
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px;padding-top:14px;border-top:1px solid #e2e8f0;">
          <button type="button" class="btn btn-secondary" id="modal-close-role">Close</button>
          ${
            r.open && s.applicationsOpen
              ? `<button type="button" class="btn btn-primary" id="modal-apply-role">Apply for ${esc(r.title)} →</button>`
              : `<span class="badge badge-closed">Currently Closed</span>`
          }
        </div>`
    );

    document.getElementById('modal-close-role')?.addEventListener('click', closeModal);
    document.getElementById('modal-apply-role')?.addEventListener('click', () => {
      closeModal();
      state.roleId = r.id;
      state.step = Math.max(0, state.step === 2 ? 2 : 0);
      saveDraft();
      navigate('apply');
      showToast(`${r.title} pre-selected!`);
    });
  }

  // ---------------------------------------------------------------------------
  // VIEW 3: Authentication (Login / Register / 6-Digit Email OTP Verification)
  // ---------------------------------------------------------------------------
  function renderAuthView() {
    const container = document.getElementById('view-auth');
    const s = state.settings;
    let cardHtml = '';

    if (state.authTab === 'verify' && state.user) {
      cardHtml = `
        <h2 style="margin:0 0 6px;color:#091530;">Verify Your Email</h2>
        <p style="margin:0 0 14px;font-size:0.88rem;color:#475569;">
          Hi <strong>${esc(state.user.firstName)}</strong>, enter the <strong>6-digit verification code</strong> sent to <strong>${esc(state.user.email)}</strong>.
        </p>
        ${state.emailConfigured
          ? '<div class="callout callout-info">Check your inbox and spam folder for the six-digit verification code.</div>'
          : `<div class="callout callout-warn">Email delivery is temporarily unavailable. Contact <a href="mailto:${esc(s.supportEmail)}">${esc(s.supportEmail)}</a> to restore verification access.</div>`}
        <form id="otp-form">
          <div class="otp-inputs">
            ${[0, 1, 2, 3, 4, 5].map((i) => `<input type="text" inputmode="numeric" maxlength="1" class="otp-digit" data-otp-idx="${i}" aria-label="Digit ${i + 1}" />`).join('')}
          </div>
          <div class="callout callout-error" id="auth-err" hidden></div>
          <button type="submit" class="btn btn-primary" style="width:100%;">Verify Email &amp; Continue</button>
        </form>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:0.82rem;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-resend-otp">Resend Code</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-otp-logout">Switch Account</button>
        </div>`;
    } else {
      const isReg = state.authTab === 'register';
      cardHtml = `
        <div class="auth-tabs">
          <button type="button" class="auth-tab ${!isReg ? 'active' : ''}" data-auth-tab="login">Sign In</button>
          <button type="button" class="auth-tab ${isReg ? 'active' : ''}" data-auth-tab="register">Create Account</button>
        </div>
        <h2 style="margin:0 0 6px;color:#091530;">${isReg ? 'Create Applicant Account' : 'Welcome Back'}</h2>
        <p style="margin:0 0 18px;font-size:0.86rem;color:#64748b;">
          ${isReg ? 'Register to receive a 6-digit email verification code and apply.' : 'Sign in to continue your application or access your authorized dashboard.'}
        </p>
        <div class="callout callout-error" id="auth-err" hidden></div>
        <form id="auth-form" style="display:flex;flex-direction:column;gap:14px;">
          ${isReg ? `<div class="field-group"><label class="field-label">Full Name <span class="req">*</span></label><input class="input" name="name" placeholder="e.g., Ayesha Rahman" required /></div>` : ''}
          <div class="field-group"><label class="field-label">Email Address <span class="req">*</span></label><input class="input" name="email" type="email" placeholder="you@example.com" required /></div>
          <div class="field-group"><label class="field-label">Password <span class="req">*</span></label><input class="input" name="password" type="password" placeholder="${isReg ? 'At least 6 characters' : 'Enter your password'}" required /></div>
          <button type="submit" class="btn btn-primary" style="width:100%;margin-top:4px;">${isReg ? 'Register &amp; Send 6-Digit Code' : 'Sign In'}</button>
        </form>
        `;
    }

    container.innerHTML = `
      <div class="auth-split">
        <div class="auth-brand-pane">
          <img src="assets/logo.jpg" alt="M-Square Devs Logo" />
          <h1 style="margin:0;font-size:clamp(1.7rem,2.6vw,2.3rem);line-height:1.2;">${esc(s.companyName)}<br /><span style="color:#22d3ee;">${esc(s.recruitmentTitle)}</span></h1>
          <p style="margin:0;color:#cbd5e1;font-size:0.96rem;max-width:460px;">${esc(s.tagline)}</p>
          <ul style="margin:8px 0 0;padding-left:18px;color:#cbd5e1;font-size:0.88rem;line-height:1.8;">
            <li>Secure email verification with a <strong>6-digit OTP code</strong></li>
            <li>Automated confirmation email with your role’s full requirements</li>
            <li>Track your submitted application status anytime</li>
            <li>Role-protected HR Dashboard &amp; Admin Panel</li>
          </ul>
        </div>
        <div class="auth-form-pane">
          <div class="auth-card">${cardHtml}</div>
        </div>
      </div>`;

    container.querySelectorAll('[data-auth-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        state.authTab = b.dataset.authTab;
        renderAuthView();
      });
    });

    const authForm = document.getElementById('auth-form');
    if (authForm) {
      authForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('auth-err');
        errEl.hidden = true;
        const fd = new FormData(authForm);
        const body = Object.fromEntries(fd.entries());
        try {
          if (state.authTab === 'register') {
            const res = await api('/api/auth/register', { method: 'POST', body });
            state.user = res.user;
            state.authTab = 'verify';
            prefillFromUser();
            syncShell();
            renderAuthView();
            showToast(res.message);
          } else {
            const res = await api('/api/auth/login', { method: 'POST', body });
            state.user = res.user;
            prefillFromUser();
            if (res.needsVerification) {
              state.authTab = 'verify';
              renderAuthView();
              showToast('Please verify your email to continue.');
            } else {
              showToast(`Welcome back, ${state.user.firstName}!`);
              navigate(state.user.role === 'admin' ? 'admin' : state.user.role === 'hr' ? 'hr' : 'apply');
            }
          }
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        }
      });
    }

    const otpForm = document.getElementById('otp-form');
    if (otpForm) {
      const inputs = Array.from(otpForm.querySelectorAll('.otp-digit'));
      inputs[0]?.focus();
      inputs.forEach((inp, i) => {
        inp.addEventListener('input', () => {
          inp.value = inp.value.replace(/\D/g, '').slice(0, 1);
          if (inp.value && inputs[i + 1]) inputs[i + 1].focus();
        });
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Backspace' && !inp.value && inputs[i - 1]) inputs[i - 1].focus();
        });
        inp.addEventListener('paste', (e) => {
          const text = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
          if (text) {
            e.preventDefault();
            text.split('').forEach((ch, idx) => { if (inputs[idx]) inputs[idx].value = ch; });
            inputs[Math.min(text.length, 5)]?.focus();
          }
        });
      });

      otpForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('auth-err');
        errEl.hidden = true;
        const code = inputs.map((x) => x.value).join('');
        try {
          const res = await api('/api/auth/verify-otp', { method: 'POST', body: { code } });
          state.user = res.user;
          prefillFromUser();
          showToast(res.message);
          navigate('apply');
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        }
      });

      document.getElementById('btn-resend-otp')?.addEventListener('click', async () => {
        try {
          const res = await api('/api/auth/resend-otp', { method: 'POST' });
          showToast(res.message);
        } catch (err) {
          showToast(err.message);
        }
      });

      document.getElementById('btn-otp-logout')?.addEventListener('click', handleLogout);
    }
  }

  // ---------------------------------------------------------------------------
  // VIEW 4: My Applications (Applicant Self-Service)
  // ---------------------------------------------------------------------------
  async function renderMyApplicationsView() {
    const container = document.getElementById('view-my');
    container.innerHTML = `<div class="container-fluid"><div class="empty-state">Loading your applications...</div></div>`;
    try {
      const { applications } = await api('/api/applications/mine');
      container.innerHTML = `
        <div class="container-fluid">
          <div class="dash-header">
            <div>
              <h1>My Applications</h1>
              <p>Welcome, ${esc(state.user?.firstName || '')}. Track your internship submissions and review status.</p>
            </div>
            <button type="button" class="btn btn-primary" id="my-apply-new">+ New Application</button>
          </div>
          ${
            applications.length
              ? `<div class="table-card"><table class="data-table">
                  <thead><tr><th>Ref ID</th><th>Position</th><th>Academic Info</th><th>CV</th><th>Status</th><th>Submitted</th></tr></thead>
                  <tbody>${applications
                    .map(
                      (a) => `<tr>
                        <td><strong>${esc(a.refId)}</strong></td>
                        <td><strong>${esc(a.positionTitle)}</strong></td>
                        <td>${esc(a.academicSystem === 'tri' ? 'Tri' : 'Dual')} • ${esc(a.studyYear)} ${esc(a.semester)}</td>
                        <td><a href="/api/applications/${encodeURIComponent(a.refId)}/cv" target="_blank" rel="noopener">View PDF</a></td>
                        <td><span class="badge ${statusBadge(a.status)}">${esc(a.status)}</span></td>
                        <td>${esc(new Date(a.submittedAt).toLocaleDateString())}</td>
                      </tr>`
                    )
                    .join('')}</tbody>
                </table></div>`
              : `<div class="card"><div class="empty-state">You have not submitted any application yet.</div></div>`
          }
        </div>`;
      document.getElementById('my-apply-new').addEventListener('click', () => {
        resetDraft();
        navigate('apply');
      });
    } catch (err) {
      container.innerHTML = `<div class="container-fluid"><div class="callout callout-error">${esc(err.message)}</div></div>`;
    }
  }

  function statusBadge(st) {
    return (
      { New: 'badge-blue', Shortlisted: 'badge-indigo', Interview: 'badge-cyan', Selected: 'badge-open', Rejected: 'badge-closed' }[st] ||
      'badge-slate'
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW 5: HR Dashboard (Admin + Admin-Granted HR Staff ONLY)
  // ---------------------------------------------------------------------------
  async function renderHrView() {
    const container = document.getElementById('view-hr');
    const { search, role, status } = state.hrFilters;
    const qs = new URLSearchParams({ ...(search && { search }), ...(role && { role }), ...(status && { status }) });

    try {
      const data = await api(`/api/hr/applications?${qs}`);
      const c = data.counts;
      container.innerHTML = `
        <div class="container-fluid">
          <div class="dash-header">
            <div>
              <h1>HR Recruitment Dashboard</h1>
              <p>Authorized access for Admins &amp; HR staff • Review candidates, update stages, score (0–10), and export CSV.</p>
            </div>
            <a class="btn btn-primary" href="/api/hr/export.csv">Export CSV</a>
          </div>

          <div class="kpi-grid">
            <div class="kpi-card highlight"><span class="kpi-label">Total Applications</span><div class="kpi-value">${c.total}</div></div>
            <div class="kpi-card"><span class="kpi-label">New</span><div class="kpi-value">${c.byStatus.New || 0}</div></div>
            <div class="kpi-card"><span class="kpi-label">Shortlisted</span><div class="kpi-value">${c.byStatus.Shortlisted || 0}</div></div>
            <div class="kpi-card"><span class="kpi-label">Interview</span><div class="kpi-value">${c.byStatus.Interview || 0}</div></div>
            <div class="kpi-card"><span class="kpi-label">Selected</span><div class="kpi-value">${c.byStatus.Selected || 0}</div></div>
            <div class="kpi-card"><span class="kpi-label">Rejected</span><div class="kpi-value">${c.byStatus.Rejected || 0}</div></div>
          </div>

          <div class="toolbar">
            <div class="toolbar-left">
              <input type="text" class="input" id="hr-q" placeholder="Search name, email, ref, university..." value="${esc(search)}" />
              <select class="select" id="hr-role">
                <option value="">All Roles</option>
                ${state.roles.map((r) => `<option value="${esc(r.id)}" ${role === r.id ? 'selected' : ''}>${esc(r.title)} (${c.byRole[r.id] || 0})</option>`).join('')}
              </select>
              <select class="select" id="hr-status">
                <option value="">All Statuses</option>
                ${['New', 'Shortlisted', 'Interview', 'Selected', 'Rejected'].map((st) => `<option value="${st}" ${status === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="hr-refresh">Refresh</button>
          </div>

          <div class="table-card">
            ${
              data.applications.length
                ? `<table class="data-table">
                    <thead><tr><th>Ref / Date</th><th>Applicant</th><th>Role</th><th>University / System</th><th>Score</th><th>Status</th><th>Actions</th></tr></thead>
                    <tbody>${data.applications
                      .map(
                        (a) => `<tr>
                          <td><strong>${esc(a.refId)}</strong><br /><small style="color:#64748b;">${esc(new Date(a.submittedAt).toLocaleDateString())}</small></td>
                          <td><strong>${esc(a.fullName)}</strong><br /><small style="color:#64748b;">${esc(a.email)}</small></td>
                          <td><span class="badge badge-blue">${esc(a.positionTitle)}</span></td>
                          <td>${esc(a.university)}<br /><small style="color:#64748b;">${esc(a.academicSystem === 'tri' ? 'Tri' : 'Dual')} • ${esc(a.studyYear)} ${esc(a.semester)}</small></td>
                          <td><strong>${a.score !== null && a.score !== undefined ? `${a.score}/10` : '—'}</strong></td>
                          <td><span class="badge ${statusBadge(a.status)}">${esc(a.status)}</span></td>
                          <td style="white-space:nowrap;">
                            <button type="button" class="btn btn-secondary btn-sm" data-review-ref="${esc(a.refId)}">Review</button>
                            ${state.user.role === 'admin' ? `<button type="button" class="btn btn-danger btn-sm" data-del-app="${esc(a.refId)}">Delete</button>` : ''}
                          </td>
                        </tr>`
                      )
                      .join('')}</tbody>
                  </table>`
                : `<div class="empty-state">No applications found matching your filters.</div>`
            }
          </div>
        </div>`;

      document.getElementById('hr-q')?.addEventListener('change', (e) => { state.hrFilters.search = e.target.value; renderHrView(); });
      document.getElementById('hr-role')?.addEventListener('change', (e) => { state.hrFilters.role = e.target.value; renderHrView(); });
      document.getElementById('hr-status')?.addEventListener('change', (e) => { state.hrFilters.status = e.target.value; renderHrView(); });
      document.getElementById('hr-refresh')?.addEventListener('click', renderHrView);
      container.querySelectorAll('[data-review-ref]').forEach((b) =>
        b.addEventListener('click', () => openHrReviewModal(data.applications.find((x) => x.refId === b.dataset.reviewRef)))
      );
      container.querySelectorAll('[data-del-app]').forEach((b) =>
        b.addEventListener('click', async () => {
          if (!confirm('Delete this application and its uploaded PDF permanently?')) return;
          try {
            await api(`/api/hr/applications/${encodeURIComponent(b.dataset.delApp)}`, { method: 'DELETE' });
            showToast('Application deleted');
            renderHrView();
          } catch (err) { showToast(err.message); }
        })
      );
    } catch (err) {
      container.innerHTML = `<div class="container-fluid"><div class="callout callout-error">${esc(err.message)}</div></div>`;
    }
  }

  function openHrReviewModal(a) {
    if (!a) return;
    const links = [
      a.linkedinUrl ? `<a href="${esc(a.linkedinUrl)}" target="_blank" rel="noopener" class="badge badge-blue">LinkedIn ↗</a>` : '',
      a.githubUrl ? `<a href="${esc(a.githubUrl)}" target="_blank" rel="noopener" class="badge badge-slate">GitHub ↗</a>` : '',
      a.portfolioUrl ? `<a href="${esc(a.portfolioUrl)}" target="_blank" rel="noopener" class="badge badge-indigo">Portfolio ↗</a>` : '',
      `<a href="/api/applications/${encodeURIComponent(a.refId)}/cv" target="_blank" rel="noopener" class="badge badge-cyan">Open PDF CV ↗</a>`,
    ].filter(Boolean).join(' ');

    openModal(
      `${a.fullName} — ${a.positionTitle}`,
      `${a.refId} • ${a.email} • ${a.phone}`,
      `
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;">${links}</div>
        <div class="callout callout-info" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;align-items:end;">
          <div class="field-group">
            <label class="field-label">Status</label>
            <select id="rv-status" class="select">
              ${['New', 'Shortlisted', 'Interview', 'Selected', 'Rejected'].map((st) => `<option value="${st}" ${a.status === st ? 'selected' : ''}>${st}</option>`).join('')}
            </select>
          </div>
          <div class="field-group">
            <label class="field-label">Score (0–10)</label>
            <input id="rv-score" type="number" min="0" max="10" step="0.5" class="input" value="${a.score ?? ''}" placeholder="e.g. 8" />
          </div>
          <div class="field-group" style="grid-column:1/-1;">
            <label class="field-label">Reviewer Notes</label>
            <textarea id="rv-notes" class="textarea" style="min-height:68px;" placeholder="Strengths, portfolio comments, interview notes...">${esc(a.reviewerNotes || '')}</textarea>
          </div>
          <div><button type="button" class="btn btn-primary btn-sm" id="rv-save">Save Review</button></div>
        </div>
        <div class="detail-grid">
          <div class="detail-cell"><small>University &amp; Department</small><div>${esc(a.university)} — ${esc(a.department)}</div></div>
          <div class="detail-cell"><small>Academic System</small><div>${esc(a.academicSystemLabel)}<br/>${esc(a.studyYear)} • ${esc(a.semester)}</div></div>
          <div class="detail-cell"><small>Location</small><div>${esc(a.location)}</div></div>
          <div class="detail-cell"><small>Referral Source</small><div>${esc(a.referralSource || '—')}</div></div>
          ${Object.entries(a.answers || {})
            .map(([q, v]) => `<div class="detail-cell ${String(v).length > 60 ? 'full' : ''}"><small>${esc(q)}</small><div>${esc(v || '—')}</div></div>`)
            .join('')}
          ${a.comments ? `<div class="detail-cell full"><small>Additional Comments</small><div>${esc(a.comments)}</div></div>` : ''}
        </div>`
    );

    document.getElementById('rv-save').addEventListener('click', async () => {
      try {
        await api(`/api/hr/applications/${encodeURIComponent(a.refId)}`, {
          method: 'PATCH',
          body: {
            status: document.getElementById('rv-status').value,
            score: document.getElementById('rv-score').value,
            reviewerNotes: document.getElementById('rv-notes').value,
          },
        });
        showToast('Review saved');
        closeModal();
        renderHrView();
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // VIEW 6: Full-Control Admin Panel (Admin ONLY)
  // ---------------------------------------------------------------------------
  async function renderAdminView() {
    const container = document.getElementById('view-admin');
    const tabs = [
      ['overview', 'Overview'],
      ['users', 'Users & Access'],
      ['settings', 'Site Settings'],
      ['roles', 'Role Specifications'],
      ['email', 'Email / SMTP'],
      ['security', 'Security'],
    ];

    container.innerHTML = `
      <div class="container-fluid">
        <div class="dash-header">
          <div>
            <h1>Admin Control Panel</h1>
            <p>Full system control: manage HR access, edit live site settings, customize role specs, configure SMTP, and audit emails.</p>
          </div>
          <span class="badge ${state.emailConfigured ? 'badge-open' : 'badge-amber'}">
            Email: ${state.emailConfigured ? 'SMTP Active' : 'SMTP Setup Required'}
          </span>
        </div>
        ${state.user?.mustChangePassword ? `<div class="callout callout-warn"><strong>Security Reminder:</strong> You are using the default bootstrap admin password. Please update it right away in the <b>Security</b> tab.</div>` : ''}
        <div class="admin-tabs">
          ${tabs.map(([id, lbl]) => `<button type="button" class="admin-tab ${state.adminTab === id ? 'active' : ''}" data-admin-tab="${id}">${esc(lbl)}</button>`).join('')}
        </div>
        <div id="admin-tab-body"><div class="empty-state">Loading...</div></div>
      </div>`;

    container.querySelectorAll('[data-admin-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        state.adminTab = b.dataset.adminTab;
        renderAdminView();
      })
    );

    const body = document.getElementById('admin-tab-body');
    try {
      if (state.adminTab === 'overview') {
        const o = await api('/api/admin/overview');
        body.innerHTML = `
          <div class="kpi-grid">
            <div class="kpi-card highlight"><span class="kpi-label">Total Applications</span><div class="kpi-value">${o.totalApplications}</div></div>
            <div class="kpi-card"><span class="kpi-label">Pending Reviews</span><div class="kpi-value">${o.pendingReviews}</div></div>
            <div class="kpi-card"><span class="kpi-label">Shortlisted+</span><div class="kpi-value">${o.shortlisted}</div></div>
            <div class="kpi-card"><span class="kpi-label">Registered Users</span><div class="kpi-value">${o.totalUsers}</div></div>
            <div class="kpi-card"><span class="kpi-label">Verified Emails</span><div class="kpi-value">${o.verifiedUsers}</div></div>
            <div class="kpi-card"><span class="kpi-label">HR Staff Access</span><div class="kpi-value">${o.hrStaffCount}</div></div>
            <div class="kpi-card"><span class="kpi-label">Emails Logged</span><div class="kpi-value">${o.emailsSent}</div></div>
            <div class="kpi-card"><span class="kpi-label">Portal Status</span><div class="kpi-value" style="font-size:1.25rem;color:${o.applicationsOpen ? '#059669' : '#dc2626'};">${o.applicationsOpen ? 'OPEN' : 'CLOSED'}</div></div>
          </div>
          <div class="card"><div class="section-body">
            <h3 style="margin:0 0 12px;color:#091530;">Applications by Role</h3>
            <div style="display:grid;gap:10px;">
              ${state.roles
                .map((r) => {
                  const n = o.byRole[r.id] || 0;
                  const pct = o.totalApplications ? Math.round((n / o.totalApplications) * 100) : 0;
                  return `<div>
                    <div style="display:flex;justify-content:space-between;font-size:0.86rem;font-weight:700;margin-bottom:4px;"><span>${esc(r.title)}</span><span>${n} (${pct}%)</span></div>
                    <div class="progress-track" style="margin:0;"><div class="progress-fill" style="width:${pct}%"></div></div>
                  </div>`;
                })
                .join('')}
            </div>
          </div></div>`;
      } else if (state.adminTab === 'users') {
        const { users } = await api('/api/admin/users');
        body.innerHTML = `
          <div class="callout callout-info">Grant or revoke <strong>HR Dashboard</strong> access for any team member below. Only <code>hr</code> and <code>admin</code> roles can view the HR Dashboard.</div>
          <div class="table-card"><table class="data-table">
            <thead><tr><th>Name</th><th>Email</th><th>Verified</th><th>Access Role</th><th>Joined</th><th>Actions</th></tr></thead>
            <tbody>${users
              .map(
                (u) => `<tr>
                  <td><strong>${esc(u.name)}</strong></td>
                  <td>${esc(u.email)}</td>
                  <td><span class="badge ${u.verified ? 'badge-open' : 'badge-amber'}">${u.verified ? 'Verified' : 'Unverified'}</span></td>
                  <td>
                    <select class="select" style="padding:5px 8px;font-size:0.8rem;max-width:130px;" data-user-role="${esc(u.id)}" ${u.id === state.user.id ? 'disabled' : ''}>
                      <option value="user" ${u.role === 'user' ? 'selected' : ''}>Applicant</option>
                      <option value="hr" ${u.role === 'hr' ? 'selected' : ''}>HR Access</option>
                      <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
                    </select>
                  </td>
                  <td>${esc(new Date(u.createdAt).toLocaleDateString())}</td>
                  <td>
                    ${!u.verified ? `<button type="button" class="btn btn-secondary btn-sm" data-verify-uid="${esc(u.id)}">Mark Verified</button>` : ''}
                    ${u.id !== state.user.id ? `<button type="button" class="btn btn-danger btn-sm" data-del-uid="${esc(u.id)}">Delete</button>` : '<span class="badge badge-indigo">You</span>'}
                  </td>
                </tr>`
              )
              .join('')}</tbody>
          </table></div>`;

        body.querySelectorAll('[data-user-role]').forEach((sel) =>
          sel.addEventListener('change', async () => {
            try {
              await api(`/api/admin/users/${sel.dataset.userRole}`, { method: 'PATCH', body: { role: sel.value } });
              showToast(`Updated access role to ${sel.value.toUpperCase()}`);
            } catch (err) { showToast(err.message); renderAdminView(); }
          })
        );
        body.querySelectorAll('[data-verify-uid]').forEach((b) =>
          b.addEventListener('click', async () => {
            try {
              await api(`/api/admin/users/${b.dataset.verifyUid}`, { method: 'PATCH', body: { verified: true } });
              showToast('User marked verified');
              renderAdminView();
            } catch (err) { showToast(err.message); }
          })
        );
        body.querySelectorAll('[data-del-uid]').forEach((b) =>
          b.addEventListener('click', async () => {
            if (!confirm('Delete this user account?')) return;
            try {
              await api(`/api/admin/users/${b.dataset.delUid}`, { method: 'DELETE' });
              showToast('User deleted');
              renderAdminView();
            } catch (err) { showToast(err.message); }
          })
        );
      } else if (state.adminTab === 'settings') {
        const s = state.settings;
        body.innerHTML = `
          <form class="card" id="admin-settings-form">
            <div class="section-body field-grid">
              <div class="field-group"><label class="field-label">Company Name</label><input class="input" name="companyName" value="${esc(s.companyName)}" /></div>
              <div class="field-group"><label class="field-label">Recruitment Title</label><input class="input" name="recruitmentTitle" value="${esc(s.recruitmentTitle)}" /></div>
              <div class="field-group field-full"><label class="field-label">Tagline</label><input class="input" name="tagline" value="${esc(s.tagline)}" /></div>
              <div class="field-group"><label class="field-label">Official Contact Email (About Section)</label><input class="input" name="officialEmail" type="email" value="${esc(s.officialEmail)}" /></div>
              <div class="field-group"><label class="field-label">Support Email (Footer)</label><input class="input" name="supportEmail" type="email" value="${esc(s.supportEmail)}" /></div>
              <div class="field-group"><label class="field-label">Internship Duration</label><input class="input" name="internshipDuration" value="${esc(s.internshipDuration)}" /></div>
              <div class="field-group"><label class="field-label">Weekly Commitment</label><input class="input" name="weeklyCommitment" value="${esc(s.weeklyCommitment)}" /></div>
              <div class="field-group"><label class="field-label">Location</label><input class="input" name="location" value="${esc(s.location)}" /></div>
              <div class="field-group" style="justify-content:center;">
                <label class="decl-item ${s.applicationsOpen ? 'checked' : ''}" style="margin:0;">
                  <input type="checkbox" name="applicationsOpen" ${s.applicationsOpen ? 'checked' : ''} />
                  <span><strong>Applications Open</strong> (uncheck to pause submissions)</span>
                </label>
              </div>
              <div class="field-group field-full"><label class="field-label">Announcement Banner (optional top strip)</label><input class="input" name="announcementBanner" placeholder="Leave empty to hide..." value="${esc(s.announcementBanner)}" /></div>
              <div class="field-group field-full"><label class="field-label">Unpaid Notice Text</label><textarea class="textarea" name="unpaidNotice">${esc(s.unpaidNotice)}</textarea></div>
              <div class="field-group field-full"><label class="field-label">About Summary</label><textarea class="textarea" name="aboutSummary">${esc(s.aboutSummary)}</textarea></div>
              <div class="field-group"><label class="field-label">Mission</label><textarea class="textarea" name="aboutMission">${esc(s.aboutMission)}</textarea></div>
              <div class="field-group"><label class="field-label">Vision</label><textarea class="textarea" name="aboutVision">${esc(s.aboutVision)}</textarea></div>
              <div class="field-group field-full"><label class="field-label">Chairman’s Message <span class="field-help">Company Chairman · Founder &amp; CEO</span></label><textarea class="textarea" name="chairmanMessage" rows="4">${esc(s.chairmanMessage || '')}</textarea></div>
              <div class="field-group field-full"><label class="field-label">Vice Chairman’s Message <span class="field-help">Vice Chairman · Co-Founder &amp; Managing Director</span></label><textarea class="textarea" name="managingDirectorMessage" rows="4">${esc(s.managingDirectorMessage || '')}</textarea></div>
              <div class="field-group field-full"><label class="field-label">Confirmation Message</label><textarea class="textarea" name="confirmationMessage">${esc(s.confirmationMessage)}</textarea></div>
            </div>
            <div class="section-footer"><span class="field-help">Changes take effect immediately across the entire website.</span><button type="submit" class="btn btn-primary">Save Live Settings</button></div>
          </form>`;

        document.getElementById('admin-settings-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const payload = Object.fromEntries(fd.entries());
          payload.applicationsOpen = e.target.querySelector('[name="applicationsOpen"]').checked;
          try {
            const res = await api('/api/admin/settings', { method: 'PUT', body: payload });
            state.settings = res.settings;
            syncShell();
            showToast(res.message);
          } catch (err) { showToast(err.message); }
        });
      } else if (state.adminTab === 'roles') {
        const r = state.roles.find((x) => x.id === state.selectedAdminRoleId) || state.roles[0];
        const lines = (arr) => (arr || []).join('\n');
        body.innerHTML = `
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px;">
            ${state.roles.map((x) => `<button type="button" class="btn ${x.id === r.id ? 'btn-primary' : 'btn-secondary'} btn-sm" data-pick-role="${esc(x.id)}">${esc(x.title)}</button>`).join('')}
          </div>
          <form class="card" id="admin-role-form">
            <div class="section-body field-grid">
              <div class="field-group"><label class="field-label">Role Title</label><input class="input" name="title" value="${esc(r.title)}" /></div>
              <div class="field-group" style="justify-content:center;">
                <label class="decl-item ${r.open ? 'checked' : ''}" style="margin:0;">
                  <input type="checkbox" name="open" ${r.open ? 'checked' : ''} />
                  <span><strong>Role Open for Applications</strong></span>
                </label>
              </div>
              <div class="field-group field-full"><label class="field-label">Short Card Summary</label><input class="input" name="shortDesc" value="${esc(r.shortDesc)}" /></div>
              <div class="field-group field-full"><label class="field-label">Full Role Overview</label><textarea class="textarea" name="overview">${esc(r.overview)}</textarea></div>
              <div class="field-group"><label class="field-label">Requirements (one per line)</label><textarea class="textarea" name="requirements">${esc(lines(r.requirements))}</textarea></div>
              <div class="field-group"><label class="field-label">Preferred Skills (one per line)</label><textarea class="textarea" name="preferredSkills">${esc(lines(r.preferredSkills))}</textarea></div>
              <div class="field-group"><label class="field-label">Responsibilities (one per line)</label><textarea class="textarea" name="responsibilities">${esc(lines(r.responsibilities))}</textarea></div>
              <div class="field-group"><label class="field-label">Learning Outcomes (one per line)</label><textarea class="textarea" name="outcomes">${esc(lines(r.outcomes))}</textarea></div>
              <div class="field-group field-full"><label class="field-label">Tools &amp; Technologies (comma separated)</label><input class="input" name="tools" value="${esc((r.tools || []).join(', '))}" /></div>
            </div>
            <div class="section-footer"><span class="field-help">Updates both the About Page AND Application Received emails live.</span><button type="submit" class="btn btn-primary">Save Role Specification</button></div>
          </form>`;

        body.querySelectorAll('[data-pick-role]').forEach((b) =>
          b.addEventListener('click', () => { state.selectedAdminRoleId = b.dataset.pickRole; renderAdminView(); })
        );
        document.getElementById('admin-role-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          const splitLines = (v) => v.split('\n').map((x) => x.trim()).filter(Boolean);
          const payload = {
            title: f.title.value,
            open: f.open.checked,
            shortDesc: f.shortDesc.value,
            overview: f.overview.value,
            requirements: splitLines(f.requirements.value),
            preferredSkills: splitLines(f.preferredSkills.value),
            responsibilities: splitLines(f.responsibilities.value),
            outcomes: splitLines(f.outcomes.value),
            tools: f.tools.value.split(',').map((x) => x.trim()).filter(Boolean),
          };
          try {
            const res = await api(`/api/admin/roles/${encodeURIComponent(r.id)}`, { method: 'PUT', body: payload });
            const idx = state.roles.findIndex((x) => x.id === r.id);
            if (idx >= 0) state.roles[idx] = res.role;
            showToast(res.message);
          } catch (err) { showToast(err.message); }
        });
      } else if (state.adminTab === 'email') {
        const [smtp, outboxRes] = await Promise.all([api('/api/admin/smtp'), api('/api/admin/outbox')]);
        body.innerHTML = `
          <form class="card" id="smtp-form" style="margin-bottom:20px;">
            <div class="section-header">
              <h3 class="section-title" style="font-size:1.1rem;">SMTP Email Configuration (Gmail / Custom)</h3>
              <p class="section-desc">Application confirmations are sent from ${esc(state.settings.supportEmail || 'm2devs.support@gmail.com')}. Use that mailbox as the SMTP username, or configure it as an authorized sender.</p>
            </div>
            <div class="section-body field-grid">
              <div class="field-group field-full">
                <label class="decl-item ${smtp.enabled ? 'checked' : ''}" style="margin:0;">
                  <input type="checkbox" name="enabled" ${smtp.enabled ? 'checked' : ''} />
                  <span><strong>Enable Live SMTP Email Delivery</strong></span>
                </label>
              </div>
              <div class="field-group"><label class="field-label">SMTP Host</label><input class="input" name="host" placeholder="smtp.gmail.com" value="${esc(smtp.host)}" /></div>
              <div class="field-group"><label class="field-label">SMTP Port</label><input class="input" name="port" type="number" value="${esc(smtp.port)}" /></div>
              <div class="field-group"><label class="field-label">SMTP Username</label><input class="input" name="user" placeholder="m2devs.support@gmail.com" value="${esc(smtp.user)}" /></div>
              <div class="field-group"><label class="field-label">SMTP App Password ${smtp.hasPassword ? '<span class="badge badge-open">Saved</span>' : ''}</label><input class="input" name="pass" type="password" placeholder="${smtp.hasPassword ? 'Leave blank to keep saved password' : 'Enter App Password'}" /></div>
              <div class="field-group"><label class="field-label">From Name</label><input class="input" name="fromName" value="${esc(smtp.fromName)}" /></div>
              <div class="field-group"><label class="field-label">From Email</label><input class="input" name="fromEmail" value="${esc(smtp.fromEmail)}" /></div>
              <div class="field-group field-full">
                <label class="decl-item ${smtp.secure ? 'checked' : ''}" style="margin:0;">
                  <input type="checkbox" name="secure" ${smtp.secure ? 'checked' : ''} />
                  <span>Use SSL/TLS (check for port 465, uncheck for port 587 STARTTLS)</span>
                </label>
              </div>
            </div>
            <div class="section-footer">
              <div style="display:flex;gap:8px;align-items:center;">
                <input class="input" id="test-mail-to" placeholder="Test recipient email..." value="${esc(state.user.email)}" style="padding:8px 10px;max-width:230px;" />
                <button type="button" class="btn btn-secondary btn-sm" id="btn-test-mail">Send Test Email</button>
              </div>
              <button type="submit" class="btn btn-primary">Save SMTP Settings</button>
            </div>
          </form>

          <div class="dash-header"><h2 style="margin:0;font-size:1.15rem;color:#091530;">Email Delivery History (${outboxRes.emails.length})</h2></div>
          <div class="table-card">
            ${
              outboxRes.emails.length
                ? `<table class="data-table">
                    <thead><tr><th>To</th><th>Subject</th><th>Type</th><th>Status</th><th>Time</th><th>Preview</th></tr></thead>
                    <tbody>${outboxRes.emails
                      .map(
                        (e) => `<tr>
                          <td>${esc(e.to)}</td>
                          <td><strong>${esc(e.subject)}</strong></td>
                          <td><span class="badge badge-indigo">${esc(e.category)}</span></td>
                          <td><span class="badge ${e.status === 'sent_smtp' ? 'badge-open' : e.status === 'failed_smtp' ? 'badge-closed' : 'badge-cyan'}">${esc(e.status)}</span></td>
                          <td>${esc(new Date(e.sentAt).toLocaleString())}</td>
                          <td><button type="button" class="btn btn-secondary btn-sm" data-mail-id="${esc(e.id)}">View HTML</button></td>
                        </tr>`
                      )
                      .join('')}</tbody>
                  </table>`
                : `<div class="empty-state">No email delivery attempts yet.</div>`
            }
          </div>`;

        document.getElementById('smtp-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          try {
            const res = await api('/api/admin/smtp', {
              method: 'PUT',
              body: {
                enabled: f.enabled.checked,
                host: f.host.value,
                port: Number(f.port.value),
                secure: f.secure.checked,
                user: f.user.value,
                pass: f.pass.value,
                fromName: f.fromName.value,
                fromEmail: f.fromEmail.value,
              },
            });
            state.emailConfigured = res.emailConfigured;
            showToast(res.message);
            renderAdminView();
          } catch (err) { showToast(err.message); }
        });

        document.getElementById('btn-test-mail').addEventListener('click', async () => {
          try {
            const res = await api('/api/admin/smtp/test', { method: 'POST', body: { to: document.getElementById('test-mail-to').value } });
            showToast('Test email sent through SMTP.');
            renderAdminView();
          } catch (err) { showToast(err.message); }
        });

        body.querySelectorAll('[data-mail-id]').forEach((b) =>
          b.addEventListener('click', async () => {
            const { email } = await api(`/api/admin/outbox/${encodeURIComponent(b.dataset.mailId)}`);
            openModal(
              email.subject,
              `To: ${email.to} • Status: ${email.status} • ${new Date(email.sentAt).toLocaleString()}`,
              `<iframe sandbox="" style="width:100%;height:560px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;" srcdoc="${esc(email.html)}"></iframe>`
            );
          })
        );
      } else if (state.adminTab === 'security') {
        body.innerHTML = `
          <form class="card" id="pw-form" style="max-width:520px;">
            <div class="section-header"><h3 class="section-title" style="font-size:1.1rem;">Change Admin Password</h3></div>
            <div class="section-body" style="display:flex;flex-direction:column;gap:14px;">
              <div class="field-group"><label class="field-label">Current Password</label><input class="input" type="password" name="currentPassword" required /></div>
              <div class="field-group"><label class="field-label">New Password (min 6 chars)</label><input class="input" type="password" name="newPassword" minlength="6" required /></div>
            </div>
            <div class="section-footer"><span></span><button type="submit" class="btn btn-primary">Update Password</button></div>
          </form>`;
        document.getElementById('pw-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const res = await api('/api/auth/change-password', { method: 'POST', body: Object.fromEntries(fd.entries()) });
            state.user = res.user;
            showToast(res.message);
            renderAdminView();
          } catch (err) { showToast(err.message); }
        });
      }
    } catch (err) {
      body.innerHTML = `<div class="callout callout-error">${esc(err.message)}</div>`;
    }
  }

  // ---------------------------------------------------------------------------
  // Boot & Global Events
  // ---------------------------------------------------------------------------
  async function boot() {
    loadDraft();

    document.querySelectorAll('[data-nav]').forEach((el) =>
      el.addEventListener('click', (e) => {
        e.preventDefault();
        navigate(el.dataset.nav);
      })
    );
    document.getElementById('mobile-menu-btn').addEventListener('click', (e) => {
      const isOpen = document.getElementById('main-nav').classList.toggle('open');
      e.currentTarget.setAttribute('aria-expanded', String(isOpen));
    });
    document.getElementById('app-modal-close').addEventListener('click', closeModal);
    document.getElementById('app-modal').addEventListener('click', (e) => {
      if (e.target.id === 'app-modal') closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    try {
      const cfg = await api('/api/config');
      state.settings = cfg.settings;
      state.roles = cfg.roles;
      state.emailConfigured = cfg.emailConfigured;
      state.user = cfg.user;
      prefillFromUser();
    } catch (err) {
      showToast('Could not load server configuration: ' + err.message, 5000);
    }

    const hashView = (window.location.hash || '#apply').replace('#', '');
    const valid = ['apply', 'about', 'auth', 'my', 'hr', 'admin'];
    navigate(valid.includes(hashView) ? hashView : 'apply');
  }

  boot();
})();
