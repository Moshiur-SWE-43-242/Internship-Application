# M-Square Devs — Internship Recruitment 2026 Portal (v2.0)

Full-stack, full-screen recruitment web application built with **Node.js, Express, MongoDB, Multer, Nodemailer, and modern HTML/CSS/JS**.

## Key Features

- **Full-Screen Corporate UI:** Full-screen recruitment portal with M-Square Devs branding.
- **About & Role Specifications:** Company information and clickable specifications for all five internship roles.
- **Contact:** Official contact in About; support email in the footer.
- **Dual-Semester Academic Logic:** 1–8 semesters across 1–4 years.
- **Tri-Semester Academic Logic:** 1–12 semesters across 1–4 years.
- **Authentication:** Hashed passwords, secure sessions, and six-digit email verification codes.
- **Application Confirmation:** Sends the applicant a receipt containing the reference ID, position, and role requirements.
- **MongoDB Persistence:** Users, applications, roles, settings, OTPs, sessions, and email history use MongoDB collections.
- **PDF CV Upload:** Validates PDF files and serves them through role-protected routes.
- **Role-Based Access:** Applicants manage applications; Admin grants HR access and controls roles and settings.

## Project Structure

```text
backend/
	server.js
	lib/       MongoDB, authentication, and mail services
frontend/    Static HTML, CSS, JavaScript, and assets
data/        Git-ignored JSON migration backup and uploaded CV files
```

## Run Locally

```bash
npm install
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173).

Before starting, copy `.env.example` to `.env`, set `MONGODB_URI` to your MongoDB Atlas connection string, and set `MONGODB_DB` to the database name. Both values are required; the server will not start without them.

For a new installation without imported users, also set `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD` in `.env`; there is no default admin password in the source. Keep `.env` private and untracked.

On the first connection to an empty MongoDB database, if `data/db.json` exists, the app imports its existing records and leaves the file as a local backup. Confirm users, applications, roles, and settings in MongoDB before removing the backup. If no legacy JSON file exists, the app seeds the initial role/site data and creates the bootstrap administrator from the environment values above.

## Bootstrap Admin

Set `ADMIN_EMAIL`, `ADMIN_NAME`, and a unique strong `ADMIN_PASSWORD` in `.env` before starting an empty installation. These values are used only to create the first administrator; they are not compiled into the app.

## Gmail SMTP Setup

1. Use the support mailbox (`m2devs.support@gmail.com`) or configure it as an authorized sender on the SMTP account.
2. Enable 2-Step Verification for that Gmail account and generate a 16-character App Password.
3. In **Admin Panel → Email / SMTP**, enable SMTP and set Host to `smtp.gmail.com`, Port to `465`, SSL/TLS on, SMTP Username to the authorized Gmail account, and From Email to `m2devs.support@gmail.com`.
4. Enter the App Password directly in the Admin Panel or `.env`, save the settings, and use **Send Test Email** to confirm delivery.

SMTP must be configured before a new account can be registered or an application submitted. Without SMTP, the portal does not generate or display test OTPs and does not claim that an email was sent. Application confirmation emails go directly to the applicant's verified account email.

## Production Deployment

- Set `NODE_ENV=production`, `MONGODB_URI`, `MONGODB_DB`, `ADMIN_EMAIL`, and a unique strong `ADMIN_PASSWORD` in the deployment environment. Keep SMTP credentials in the secret manager or deployment environment; never commit `.env`.
- If `HOST` is unset, the production server binds to `0.0.0.0`; set it explicitly if the hosting platform requires another interface. If you deploy using a copied `.env` file, change its local-only `HOST=127.0.0.1` to `HOST=0.0.0.0`. If the app runs behind one trusted reverse proxy, set `TRUST_PROXY=true` so HTTPS detection and secure-cookie behavior use trusted proxy headers correctly.
- Terminate HTTPS at the hosting platform or trusted reverse proxy. Production session cookies are marked `Secure`.
- Configure Atlas Network Access for the deployment's outbound IP addresses and use a dedicated database user with access only to this app's database.
- Configure SMTP in the Admin Panel and send a test email before opening registration. SMTP settings saved there are stored in MongoDB; restrict database access and backups accordingly.
- Monitor `GET /api/health` as the readiness endpoint. It returns `503` when MongoDB is unavailable.
- The built-in account rate limit uses in-process storage. Configure a shared rate-limit store before running multiple application replicas.
- Persist `data/uploads` on durable private storage and back it up, or replace local disk uploads with a private object store before using multiple application instances. Keep uploaded CV access behind the authenticated application routes.
- Use a process manager or hosting platform to restart failed instances, and take verified MongoDB and uploaded-file backups before production rollout.

## Troubleshooting MongoDB Atlas TLS startup errors

If startup reports `tlsv1 alert internal error` or `SSL alert number 80`, the driver reached a MongoDB endpoint but could not complete its TLS handshake. Do not disable TLS validation or set `tlsAllowInvalidCertificates`.

1. In Atlas, open the project and confirm the cluster is **Running**, not paused, and that Atlas reports a healthy primary. Wait for an election or maintenance operation to finish.
2. In **Network Access**, add the current public egress IP of the machine running Node.js. Do not leave `0.0.0.0/0` enabled as a production workaround.
3. Confirm the machine can resolve the `mongodb+srv` hostname's SRV records and reach the returned Atlas hosts over outbound TCP port `27017`. Try a trusted alternate network if an ISP, VPN, firewall, or endpoint security product could be filtering outbound connections.
4. In Atlas **Connect → Drivers**, copy a fresh Node.js connection string and verify its cluster hostname, database user, and authentication database. Keep the URI private in `.env`; percent-encode reserved characters in the username or password.
5. Once Atlas reports a healthy primary and all cluster members are reachable, restart with `npm start` and verify `http://127.0.0.1:4173/api/health` returns HTTP 200. A secondary-only read test is not sufficient: the application must create indexes and write records through the primary.
6. After the database is healthy, configure SMTP in the Admin Panel and use its test-email action. Do not test registration or submit real applicant data until both database readiness and email delivery have been confirmed.
