# Google imports: Google Cloud setup

About 15 minutes. All the values below are public (they end up in the browser), but they still go in Vercel's environment variables, not in the code.

## 1. Project
1. Go to https://console.cloud.google.com and sign in with the account that will own the app. Use your personal Google account unless WIS IT gives you a project inside the school's Google Cloud organization. An org project could be marked "Internal", which removes every Google verification for WIS users, but only IT can set that up.
2. Create a project named `Exit Ticket`.
3. On the project's dashboard, copy the **Project number** (digits, not the project ID). This is `NEXT_PUBLIC_GOOGLE_APP_ID`.

## 2. APIs
In **APIs & Services → Library**, enable:
- Google Drive API
- Google Picker API
- Google Slides API
- Google Classroom API (only needed for the roster import)

## 3. Consent screen (Google Auth Platform)
1. **Branding**: app name `Exit Ticket` and your support email. Don't upload a logo: a logo triggers Google's brand verification.
2. **Audience**: External. Leave it in **Testing** first and add your own address (and any colleague trying it) as test users. Once it works, click **Publish app**. With only `drive.file` this needs no verification.
3. **Data access**: add the scope `https://www.googleapis.com/auth/drive.file`. Add the Classroom scopes `classroom.courses.readonly` and `classroom.rosters.readonly` only when you switch the roster import on. They are sensitive scopes: in production they need Google's verification, or WIS IT trusting the app.

## 4. OAuth client
**Clients → Create client → Web application**.
- Authorized JavaScript origins: `https://exit-ticket-platform-two.vercel.app` and `http://localhost:3000`.
- No redirect URI: the app uses Google's token pop-up.
- Copy the **Client ID**. This is `NEXT_PUBLIC_GOOGLE_CLIENT_ID`.

## 5. API key (for the Picker)
**APIs & Services → Credentials → Create credentials → API key**, then edit it:
- Application restrictions: **Websites**, with `https://exit-ticket-platform-two.vercel.app/*` and `http://localhost:3000/*`.
- API restrictions: **Google Picker API** only.
- Copy the key. This is `NEXT_PUBLIC_GOOGLE_API_KEY`.

## 6. Vercel
Under Project → Settings → Environment Variables (Production, and Preview if you test branches), add:
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
- `NEXT_PUBLIC_GOOGLE_API_KEY`
- `NEXT_PUBLIC_GOOGLE_APP_ID`

`NEXT_PUBLIC_` values are inlined at build time, so redeploy afterwards.

## 7. Try it
On a unit page, click **Importer depuis Google Slides**, accept the access, and pick a deck. The deck then appears as "Google Slides, N diapositives".

## 8. WIS IT
- If WIS blocks unconfigured third-party apps, teachers see "Access blocked: your institution's administrator needs to review…". IT adds the client ID as **Trusted** under Admin console → Security → Access and data control → API controls → Manage third-party app access.
- Classroom roster: give IT the client ID and the two Classroom scopes. Once they trust it, set `NEXT_PUBLIC_GOOGLE_CLASSROOM=on` in Vercel and redeploy.
