// Google import settings. All public: an OAuth client ID, a browser API key
// restricted to this site and the Picker API, and the Cloud project number.
// Leave GOOGLE_CLIENT_ID empty and the Google buttons are not shown.

export const SCOPE_DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";
export const SCOPES_CLASSROOM = [
  "https://www.googleapis.com/auth/classroom.courses.readonly",
  "https://www.googleapis.com/auth/classroom.rosters.readonly",
];

export type GoogleConfig = { clientId: string; apiKey: string; appId: string };

/** Slides import: needs the client ID, the Picker key and the project number. */
export function googleConfig(): GoogleConfig | null {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_API_KEY ?? "";
  const appId = process.env.NEXT_PUBLIC_GOOGLE_APP_ID ?? "";
  return clientId && apiKey && appId ? { clientId, apiKey, appId } : null;
}

/**
 * Classroom roster import is off until the school allows the app
 * (its scopes are "sensitive": Google verification or the admin trusting the client ID).
 */
export function classroomEnabled() {
  return Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) && process.env.NEXT_PUBLIC_GOOGLE_CLASSROOM === "on";
}
