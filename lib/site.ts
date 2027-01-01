"use client";

/**
 * ブラウザ側でのサイトの扱い: いま開いているサイト（/sites/<id>）、サイトごとのブラウザの保存のキー、
 * D1 が無いときにブラウザの中に保存するサイトの一覧
 */

import {
  DEFAULT_BRANCH,
  DEFAULT_PREVIEW_BRANCH,
  isSiteId,
  type SiteDest,
  type SiteRecord,
} from "./site-model";
import { storageKey } from "./storage-keys";
import { withLocalSiteListLock } from "./local-site-lock";
export { withLocalSiteListLock };

/** いま開いているサイトの ID（エディタの URL /sites/<id> から読む。エディタの外では空） */
export function currentSiteId(): string {
  if (typeof window === "undefined") return "";
  const m = /^\/sites\/([^/]+)/.exec(window.location.pathname);
  if (!m) return "";
  let id: string;
  try { id = decodeURIComponent(m[1]); } catch { return ""; }
  return isSiteId(id) ? id : "";
}

/** サイトを編集する画面の URL（/sites/<id>） */
export function sitePath(id: string): string {
  return `/sites/${encodeURIComponent(id)}`;
}

/** サイトごとのブラウザの保存のキー */
export function siteKey(key: string, id: string = currentSiteId()): string {
  return `${key}:${id}`;
}

/** サイトごとに分けて保存しているキー（サイトを消すときに、一緒に消す） */
export const SITE_SCOPED_KEYS = [
  storageKey("published-v1"),
  storageKey("published-hash-v1"),
  storageKey("active-page-v1"),
  storageKey("ui-v1"),
  storageKey("unsynced-v1"),
  storageKey("comments-v1"),
  storageKey("netlify-publish-v1"),
  storageKey("mcp-reconnect-known-v1"),
  storageKey("scroll-v1"),
  storageKey("collapsed-v1"),
  storageKey("page-folders-closed-v1"),
];

/** API の URL に、いま開いているサイトを付ける */
export function siteApi(path: string, params: Record<string, string | number> = {}): string {
  const q = new URLSearchParams({ site: currentSiteId() });
  for (const [k, v] of Object.entries(params)) q.set(k, String(v));
  // D1 が無いときは、ブラウザの中に保存した公開先を一緒に送る（D1 があれば、サーバーはこれを使わない）
  if (path.startsWith("/api/publish")) {
    const dest = localDest();
    if (dest) q.set("dest", JSON.stringify(dest));
  }
  return `${path}${path.includes("?") ? "&" : "?"}${q}`;
}

/** 公開の POST に付ける、サイトと（D1 が無いときの）公開先 */
export function sitePublishFields(): { site: string; dest?: SiteDest } {
  const dest = localDest();
  return { site: currentSiteId(), ...(dest ? { dest } : {}) };
}

/* ---------- D1 が無いときの、ブラウザの中のサイトの一覧 ---------- */

const LOCAL_SITES_KEY = storageKey("sites-v1");

/** 文書の ID の衝突は、IndexedDB の側でも別に拒否する。 */
export function localSiteIdInUse(id: string, list: SiteRecord[]): boolean {
  return list.some(site => site.id === id) || isLocalSiteDeleted(id);
}

/** ブラウザ内のサイトを明示的に削除したことの記録。古いタブでの一覧の保存や後始末では消さない。 */
export const LOCAL_SITE_DELETED_KEY = storageKey("site-deleted-v1");

/** 一覧に無いこととは区別する。記録を読めない場合は削除と決めつけず、呼び出し元に失敗を返す。 */
export function isLocalSiteDeleted(id: string = currentSiteId()): boolean {
  return window.localStorage.getItem(siteKey(LOCAL_SITE_DELETED_KEY, id)) !== null;
}

/** 削除を確認した後にだけ呼ぶ。記録の保存を確定の時点とし、その後の一覧の整理は、できる範囲で行う。 */
export function deleteLocalSite(id: string): void {
  const list = loadLocalSites({ strict: true });
  if (!list.some(s => s.id === id) && !isLocalSiteDeleted(id)) throw new Error("Local site missing");
  window.localStorage.setItem(siteKey(LOCAL_SITE_DELETED_KEY, id), "1");
  saveLocalSites(list.filter(s => s.id !== id));
}

/** 表示するときは、読めない一覧を空として扱う。変更するときは、既存の一覧を壊さないよう失敗を知らせる。 */
export function loadLocalSites({ strict = false }: { strict?: boolean } = {}): SiteRecord[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(LOCAL_SITES_KEY) ?? "[]") as SiteRecord[];
    if (!Array.isArray(list)) throw new Error("Invalid local site list");
    const valid = list.filter((s) => s && isSiteId(s.id) && typeof s.name === "string");
    if (strict && valid.length !== list.length) throw new Error("Invalid local site record");
    return valid.filter(s => !isLocalSiteDeleted(s.id));
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}

/** 一覧を保存し、容量不足などで保存できなければ false を返す。 */
export function saveLocalSites(list: SiteRecord[]): boolean {
  try {
    window.localStorage.setItem(LOCAL_SITES_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/**
 * Rename the site card shown on Home without modifying SiteDoc.siteName.
 * Server-backed sites use the same PATCH endpoint as Home settings; browser-
 * only sites update the locked site-list record and retain the existing doc.
 */
export async function renameSiteRecord(id: string, name: string, serverBacked: boolean): Promise<string> {
  if (!isSiteId(id)) throw new Error("Invalid site");
  const cleaned = name.trim();
  if (!cleaned) throw new Error("Enter a site name");
  if (cleaned.length > 100) throw new Error("Site names can be up to 100 characters");

  if (serverBacked) {
    const response = await fetch(`/api/sites/${encodeURIComponent(id)}`, {
      method: "PATCH", credentials: "same-origin", redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: cleaned }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || typeof data?.site?.name !== "string" || !data.site.name.trim()) {
      throw new Error(typeof data?.error === "string" ? data.error : "Couldn't save");
    }
    return data.site.name;
  }
  return withLocalSiteListLock(() => {
    const sites = loadLocalSites({ strict: true });
    if (!sites.some((site) => site.id === id)) throw new Error("Site not found");
    const updated = sites.map((site) =>
      site.id === id ? { ...site, name: cleaned, updatedAt: Date.now() } : site);
    if (!saveLocalSites(updated)) throw new Error("Couldn't save");
    return cleaned;
  });
}

/** いま開いているサイトの最終編集時刻を、ブラウザの中のサイトの一覧に記録する */
export function touchLocalSite(at = Date.now()): void {
  const id = currentSiteId();
  void withLocalSiteListLock(() => {
    const list = loadLocalSites({ strict: true });
    if (!list.some((s) => s.id === id)) return;
    saveLocalSites(list.map((s) => (s.id === id ? { ...s, updatedAt: at, savedAt: at } : s)));
  }).catch(() => { /* Updating the timestamp is best effort; the document was already saved. */ });
}

/** ブラウザの中に保存した、いま開いているサイトの公開先（無ければ null） */
function localDest(): SiteDest | null {
  if (typeof window === "undefined") return null;
  const site = loadLocalSites().find((s) => s.id === currentSiteId());
  if (!site) return null;
  const { gitProvider, repo, branch, previewBranch, siteUrl, previewUrl } = site;
  return { gitProvider: gitProvider ?? "github", repo, branch, previewBranch, siteUrl, previewUrl };
}

/** 新しいサイトの公開先の既定値 */
export function emptyDest(): SiteDest {
  return {
    gitProvider: "github",
    repo: null,
    branch: DEFAULT_BRANCH,
    previewBranch: DEFAULT_PREVIEW_BRANCH,
    siteUrl: null,
    previewUrl: null,
  };
}
