# Google OAuth 2.0 Configuration Guide for MedRecall

MedRecall uses the server-side **OAuth 2.0 Authorization Code flow with PKCE (`S256`), signed HttpOnly state cookies, and OIDC `nonce` verification**. Your Google Client Secret stays strictly on the backend and is never exposed to the React client.

## 1. Open Google Cloud Console
1. Navigate to [Google Cloud Console](https://console.cloud.google.com/).
2. Sign in with the Google account that owns your development or organization project.

## 2. Create or Select a Google Cloud Project
1. Click the project selector dropdown in the top navigation bar.
2. Select an existing project or click **New Project**, name it (e.g., `MedRecall`), and click **Create**.

## 3. Configure the OAuth Consent Screen
1. Go to **APIs & Services → OAuth consent screen** (or **Google Auth Platform → Branding / Audience**).
2. Choose **External** (for general Gmail / Google Accounts in testing or production) or **Internal** (if restricted to a Google Workspace domain).
3. Fill in:
   - **App name:** `MedRecall`
   - **User support email:** your support email
   - **Developer contact information:** your email
4. Under **Scopes**, ensure these standard OpenID Connect scopes are included:
   - `openid`
   - `email` (`.../auth/userinfo.email`)
   - `profile` (`.../auth/userinfo.profile`)
5. While in **Testing** publishing status, add test user Gmail addresses under **Audience → Test users** so they can authenticate before app verification.

## 4. Create OAuth 2.0 Credentials
1. Go to **APIs & Services → Credentials** (or **Google Auth Platform → Clients**).
2. Click **Create Credentials → OAuth client ID**.
3. Set **Application type** to **Web application**.
4. Give it a name (e.g., `MedRecall Web Client`).

## 5. Authorized JavaScript Origins
Add the frontend origins that initiate sign-in:
- **Local development:**
  - `http://localhost:5173`
  - `http://localhost:8000`
- **Production:**
  - `https://app.yourdomain.com`

## 6. Authorized Redirect URIs
Add the backend callback endpoint (must match `GOOGLE_CALLBACK_URL` character-for-character):
- **Local development:**
  - `http://localhost:8000/api/v1/auth/google/callback`
- **Production:**
  - `https://api.yourdomain.com/api/v1/auth/google/callback`

Click **Create** and copy the generated **Client ID** and **Client Secret** (never commit them into source control).

## 7. Configure Backend Environment Variables
Copy `backend/.env.example` to `backend/.env` and set:

```env
CORS_ORIGIN=http://localhost:5173
FRONTEND_URL=http://localhost:5173
GOOGLE_CLIENT_ID=<your-google-client-id>
GOOGLE_CLIENT_SECRET=<your-google-client-secret>
GOOGLE_CALLBACK_URL=http://localhost:8000/api/v1/auth/google/callback
```

Do **not** place `GOOGLE_CLIENT_SECRET` in `frontend/.env`.

## 8. Test Google Login Locally
1. Start the backend (`cd backend; npm run dev`) and frontend (`cd frontend; npm run dev`).
2. Open `http://localhost:5173/login`.
3. Click **Continue with Google**.
4. Authenticate with a Google account:
   - A **new** Google email creates a `PATIENT` account and opens `/patient/onboarding`.
   - An **existing** account email (e.g. a Doctor, Pharmacist, or Admin created with the same email) links securely and preserves its existing role and hospital.

## 9. Production Callback Configuration
When deploying to production:
1. Serve both frontend and backend over **HTTPS**.
2. Set `NODE_ENV=production` in `backend/.env` (enforces `Secure` cookies on the OAuth state transaction cookie).
3. Update `CORS_ORIGIN`, `FRONTEND_URL`, and `GOOGLE_CALLBACK_URL` to your `https://` production URLs.
4. Add the production `https://.../api/v1/auth/google/callback` URI to **Authorized redirect URIs** in Google Cloud Console.

