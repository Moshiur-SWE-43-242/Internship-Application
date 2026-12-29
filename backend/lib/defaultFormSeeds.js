'use strict';

/**
 * Immutable v1 form definitions mirroring the original 5 internship positions.
 * Seeded once into MongoDB `formVersions` collection so legacy applications
 * stay 100% compatible while Super Admin can publish v2, v3... dynamically.
 */
const DEFAULT_ROLE_FORMS_V1 = {
  frontend: [
    { id: 'fe_tech', type: 'checkbox', label: 'Which technologies do you know?', options: ['HTML', 'CSS', 'JavaScript', 'React.js', 'Next.js', 'TypeScript', 'Tailwind CSS'], allowOther: true, required: true, fullWidth: true, order: 1 },
    { id: 'fe_htmlCss', type: 'scale', label: 'Rate your HTML/CSS skills (1–5).', required: true, fullWidth: false, order: 2, validation: { min: 1, max: 5 } },
    { id: 'fe_js', type: 'scale', label: 'Rate your JavaScript skills (1–5).', required: true, fullWidth: false, order: 3, validation: { min: 1, max: 5 } },
    { id: 'fe_react', type: 'radio', label: 'Have you built any React projects?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 4 },
    { id: 'fe_hooks', type: 'radio', label: 'Do you understand React Hooks and API integration?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 5 },
    { id: 'fe_next', type: 'radio', label: 'Have you used Next.js App Router?', options: ['Yes', 'No'], required: true, fullWidth: true, order: 6 },
    { id: 'fe_link', type: 'url', label: 'Share your best frontend project link.', placeholder: 'https://github.com/... or https://your-demo.vercel.app', required: false, fullWidth: true, order: 7 },
    { id: 'fe_resp', type: 'long_text', label: 'How do you make a website responsive?', required: true, fullWidth: true, order: 8 },
    { id: 'fe_debug', type: 'long_text', label: 'How would you debug a React component that is not rendering?', required: true, fullWidth: true, order: 9 },
  ],
  backend: [
    { id: 'be_tech', type: 'checkbox', label: 'Which technologies do you know?', options: ['Node.js', 'Express.js', 'JavaScript', 'TypeScript', 'REST API', 'PostgreSQL', 'MongoDB'], allowOther: true, required: true, fullWidth: true, order: 1 },
    { id: 'be_node', type: 'scale', label: 'Rate your Node.js skills (1–5).', required: true, fullWidth: true, order: 2, validation: { min: 1, max: 5 } },
    { id: 'be_rest', type: 'radio', label: 'Have you developed REST APIs?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 3 },
    { id: 'be_auth', type: 'radio', label: 'Have you implemented authentication?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 4 },
    { id: 'be_db', type: 'checkbox', label: 'Which databases have you used?', options: ['PostgreSQL', 'MySQL', 'MongoDB', 'SQLite', 'Firebase / Firestore', 'None yet'], allowOther: true, required: true, fullWidth: true, order: 5 },
    { id: 'be_sql', type: 'long_text', label: 'Explain the difference between SQL and NoSQL.', required: true, fullWidth: true, order: 6 },
    { id: 'be_link', type: 'url', label: 'Share your backend project or GitHub link.', placeholder: 'https://github.com/...', required: false, fullWidth: true, order: 7 },
    { id: 'be_err', type: 'long_text', label: 'How do you handle API errors and input validation?', required: true, fullWidth: true, order: 8 },
    { id: 'be_sec', type: 'long_text', label: 'How would you protect passwords and API keys?', required: true, fullWidth: true, order: 9 },
  ],
  fullstack: [
    { id: 'fs_fe', type: 'checkbox', label: 'Which frontend technologies do you know?', options: ['HTML', 'CSS', 'JavaScript', 'React.js', 'Next.js', 'TypeScript', 'Tailwind CSS', 'None yet'], allowOther: true, required: true, fullWidth: true, order: 1 },
    { id: 'fs_be', type: 'checkbox', label: 'Which backend technologies do you know?', options: ['Node.js', 'Express.js', 'Python (Django / FastAPI / Flask)', 'PHP / Laravel', 'REST API', 'GraphQL', 'None yet'], allowOther: true, required: true, fullWidth: true, order: 2 },
    { id: 'fs_db', type: 'checkbox', label: 'Which databases have you used?', options: ['PostgreSQL', 'MySQL', 'MongoDB', 'SQLite', 'Firebase / Firestore', 'None yet'], allowOther: true, required: true, fullWidth: true, order: 3 },
    { id: 'fs_app', type: 'radio', label: 'Have you developed a complete full-stack application?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 4 },
    { id: 'fs_api', type: 'radio', label: 'Have you integrated frontend with backend APIs?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 5 },
    { id: 'fs_auth', type: 'radio', label: 'Have you implemented authentication?', options: ['Yes', 'No'], required: true, fullWidth: true, order: 6 },
    { id: 'fs_link', type: 'url', label: 'Share your best full-stack project link.', placeholder: 'https://your-app.com or https://github.com/...', required: false, fullWidth: true, order: 7 },
    { id: 'fs_flow', type: 'long_text', label: 'Explain how data moves from a frontend form to a database.', required: true, fullWidth: true, order: 8 },
    { id: 'fs_chal', type: 'long_text', label: 'Describe one technical challenge you solved.', required: true, fullWidth: true, order: 9 },
  ],
  uiux: [
    { id: 'ux_tools', type: 'checkbox', label: 'Which design tools do you know?', options: ['Figma', 'Adobe XD', 'Photoshop', 'Illustrator', 'Canva'], allowOther: true, required: true, fullWidth: true, order: 1 },
    { id: 'ux_figma', type: 'scale', label: 'Rate your Figma skills (1–5).', required: true, fullWidth: true, order: 2, validation: { min: 1, max: 5 } },
    { id: 'ux_wire', type: 'radio', label: 'Have you created wireframes?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 3 },
    { id: 'ux_proto', type: 'radio', label: 'Have you created interactive prototypes?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 4 },
    { id: 'ux_resp', type: 'radio', label: 'Do you understand responsive design principles?', options: ['Yes', 'No'], required: true, fullWidth: true, order: 5 },
    { id: 'ux_link', type: 'url', label: 'Share your portfolio or Figma project link.', placeholder: 'https://figma.com/... or https://behance.net/...', required: false, fullWidth: true, order: 6 },
    { id: 'ux_friendly', type: 'long_text', label: 'What makes an interface user-friendly?', required: true, fullWidth: true, order: 7 },
    { id: 'ux_diff', type: 'long_text', label: 'Explain the difference between UI and UX.', required: true, fullWidth: true, order: 8 },
    { id: 'ux_fb', type: 'long_text', label: 'How do you use user feedback to improve a design?', required: true, fullWidth: true, order: 9 },
  ],
  graphic: [
    { id: 'gd_tools', type: 'checkbox', label: 'Which tools do you use?', options: ['Photoshop', 'Illustrator', 'Canva', 'Figma', 'Adobe Express'], allowOther: true, required: true, fullWidth: true, order: 1 },
    { id: 'gd_skill', type: 'scale', label: 'Rate your graphic design skills (1–5).', required: true, fullWidth: true, order: 2, validation: { min: 1, max: 5 } },
    { id: 'gd_social', type: 'radio', label: 'Have you designed social media posts or banners?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 3 },
    { id: 'gd_brand', type: 'radio', label: 'Have you worked on brand identity or logo design?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 4 },
    { id: 'gd_typo', type: 'radio', label: 'Do you understand typography and colour theory?', options: ['Yes', 'No'], required: true, fullWidth: true, order: 5 },
    { id: 'gd_link', type: 'url', label: 'Share your portfolio link.', placeholder: 'https://behance.net/... or https://drive.google.com/...', required: false, fullWidth: true, order: 6 },
    { id: 'gd_consist', type: 'long_text', label: 'How do you maintain consistent branding across social media platforms?', required: true, fullWidth: true, order: 7 },
    { id: 'gd_rev', type: 'long_text', label: 'How do you handle design revisions?', required: true, fullWidth: true, order: 8 },
    { id: 'gd_proj', type: 'long_text', label: 'Describe one creative design project.', required: true, fullWidth: true, order: 9 },
  ],
};

function getDefaultAvailabilityQuestions(duration = '16 weeks') {
  return [
    { id: 'av_hours', type: 'radio', label: 'How many hours can you commit weekly?', options: ['3–5 hours', '6–8 hours', '9–12 hours', '12+ hours'], required: true, fullWidth: true, order: 1 },
    { id: 'av_meetings', type: 'radio', label: 'Are you available for regular online team meetings?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 2 },
    { id: 'av_duration', type: 'radio', label: `Can you commit to the proposed ${duration} internship?`, options: ['Yes', 'No'], required: true, fullWidth: false, order: 3 },
    { id: 'av_remote', type: 'radio', label: 'Are you comfortable working remotely?', options: ['Yes', 'No'], required: true, fullWidth: false, order: 4 },
    { id: 'av_start', type: 'date', label: 'Earliest available start date', required: false, fullWidth: false, order: 5 },
    { id: 'av_sched', type: 'checkbox', label: 'What is your preferred working schedule?', options: ['Weekday mornings', 'Weekday afternoons', 'Weekday evenings', 'Weekends', 'Flexible schedule'], allowOther: true, required: true, fullWidth: true, order: 6 },
    { id: 'av_why', type: 'long_text', label: 'Why do you want to join M-Square Devs?', required: true, fullWidth: true, order: 7 },
    { id: 'av_skills', type: 'long_text', label: 'What skills do you want to develop?', required: true, fullWidth: true, order: 8 },
    { id: 'av_dead', type: 'long_text', label: 'How do you handle deadlines and teamwork?', required: true, fullWidth: true, order: 9 },
    { id: 'av_unknown', type: 'long_text', label: 'What would you do if assigned a task you do not know how to complete?', required: true, fullWidth: true, order: 10 },
  ];
}

module.exports = {
  DEFAULT_ROLE_FORMS_V1,
  getDefaultAvailabilityQuestions,
};
