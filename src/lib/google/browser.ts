// Browser side of the Google imports: Google Identity Services for a
// short-lived access token (never stored) and the Google Picker.
"use client";

type TokenResponse = { access_token?: string; error?: string; error_description?: string; scope?: string };
type TokenClient = { requestAccessToken: (o?: { prompt?: string }) => void };
type PickerDoc = { id: string; name?: string; mimeType?: string };
type PickerData = { action: string; docs?: PickerDoc[] };

type GoogleGlobal = {
  accounts: {
    oauth2: {
      initTokenClient: (c: {
        client_id: string;
        scope: string;
        include_granted_scopes?: boolean;
        callback: (r: TokenResponse) => void;
        error_callback?: (e: { type: string; message?: string }) => void;
      }) => TokenClient;
      hasGrantedAllScopes: (r: TokenResponse, ...scopes: string[]) => boolean;
    };
  };
  picker: {
    Action: { PICKED: string; CANCEL: string };
    ViewId: { PRESENTATIONS: string };
    DocsView: new (viewId: string) => { setMode: (m: string) => unknown; setIncludeFolders: (b: boolean) => unknown };
    DocsViewMode: { LIST: string };
    PickerBuilder: new () => PickerBuilder;
  };
};
type PickerBuilder = {
  addView: (v: unknown) => PickerBuilder;
  setOAuthToken: (t: string) => PickerBuilder;
  setDeveloperKey: (k: string) => PickerBuilder;
  setAppId: (id: string) => PickerBuilder;
  setLocale: (l: string) => PickerBuilder;
  setTitle: (t: string) => PickerBuilder;
  setCallback: (cb: (d: PickerData) => void) => PickerBuilder;
  build: () => { setVisible: (v: boolean) => void };
};
type Gapi = { load: (lib: string, cb: { callback: () => void; onerror: () => void }) => void };

declare global {
  interface Window {
    google?: GoogleGlobal;
    gapi?: Gapi;
  }
}

const loaded = new Map<string, Promise<void>>();

function loadScript(src: string) {
  let p = loaded.get(src);
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        loaded.delete(src);
        reject(new Error("google-script"));
      };
      document.head.appendChild(s);
    });
    loaded.set(src, p);
  }
  return p;
}

/** Thrown when the teacher closes Google's window or refuses access. */
export class GoogleCancelled extends Error {}

/**
 * Ask Google for an access token with these scopes (a consent window the first
 * time, usually one click afterwards). The token lives about an hour and is
 * kept only in memory for one import.
 */
export async function googleAccessToken(clientId: string, scopes: string[]): Promise<string> {
  await loadScript("https://accounts.google.com/gsi/client");
  const g = window.google;
  if (!g?.accounts?.oauth2) throw new Error("google-script");
  return new Promise((resolve, reject) => {
    const client = g.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: scopes.join(" "),
      include_granted_scopes: false,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new GoogleCancelled(r.error ?? "no-token"));
        if (!g.accounts.oauth2.hasGrantedAllScopes(r, ...scopes)) return reject(new GoogleCancelled("scope"));
        resolve(r.access_token);
      },
      error_callback: (e) => reject(e.type === "popup_failed_to_open" ? new Error("popup") : new GoogleCancelled(e.type)),
    });
    client.requestAccessToken();
  });
}

/** Google Picker restricted to Slides presentations. Resolves null on cancel. */
export async function pickPresentation(opts: {
  token: string;
  apiKey: string;
  appId: string;
  locale: string;
  title: string;
}): Promise<PickerDoc | null> {
  await loadScript("https://apis.google.com/js/api.js");
  const gapi = window.gapi;
  if (!gapi) throw new Error("google-script");
  await new Promise<void>((resolve, reject) =>
    gapi.load("picker", { callback: resolve, onerror: () => reject(new Error("google-script")) }),
  );
  const picker = window.google?.picker;
  if (!picker) throw new Error("google-script");
  return new Promise((resolve) => {
    const view = new picker.DocsView(picker.ViewId.PRESENTATIONS);
    view.setMode(picker.DocsViewMode.LIST);
    view.setIncludeFolders(true);
    new picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(opts.token)
      .setDeveloperKey(opts.apiKey)
      // The project number: required for drive.file to cover the picked file.
      .setAppId(opts.appId)
      .setLocale(opts.locale)
      .setTitle(opts.title)
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED && data.docs?.[0]) resolve(data.docs[0]);
        else if (data.action === picker.Action.CANCEL) resolve(null);
      })
      .build()
      .setVisible(true);
  });
}
