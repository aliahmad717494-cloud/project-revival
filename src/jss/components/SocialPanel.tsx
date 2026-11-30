// @ts-nocheck
/**
 * Social panel — P1 Social account management + automation (Big round,
 * 18 Nov 2026; backlog §P P1).
 *
 * The user connects their accounts (TikTok, Instagram, YouTube, their
 * own website, CapCut) and the agent automates content — e.g. "daily
 * make this type of video and upload it to TikTok yourself".
 *
 * HONESTY (binding): accounts start not_connected / oauth_pending.
 * There is NO password field anywhere in this panel — accounts connect
 * via OAuth only, and no real OAuth flow exists in this build yet, so
 * the panel shows each platform's honest gate note (TikTok audit →
 * private-only, Instagram personal → cannot publish, YouTube new app
 * → unlisted only, CapCut → no API, prep-only). Running an automation
 * only PREPARES a video plan (script + caption + shot list); nothing
 * is posted, no video file is rendered, and the panel never claims
 * otherwise — the user takes the plan for one-tap posting.
 *
 * Server contract (server/lib/social-routes.js):
 *   GET  /api/v1/social/platforms                 gate definitions
 *   GET  /api/v1/social/accounts                  own accounts
 *   POST /api/v1/social/accounts                  { platform, accountLabel }
 *   PUT  /api/v1/social/accounts/:id
 *   DELETE /api/v1/social/accounts/:id
 *   GET  /api/v1/social/automations               own automations
 *   POST /api/v1/social/automations               { accountId, title, topic, schedule }
 *   PUT  /api/v1/social/automations/:id
 *   DELETE /api/v1/social/automations/:id
 *   POST /api/v1/social/automations/:id/run       { confirm: true } — prepare only
 *   GET  /api/v1/social/posts                     own prepared posts
 *   POST /api/v1/social/posts/:id/handoff         mark a prepared post handed off
 *   POST /api/v1/social/templates                 { name, textStyle?, transitions?, music?, durationSeconds, aspect? }
 *   GET  /api/v1/social/templates                 own templates
 *   GET  /api/v1/social/templates/:id/capcut-package  render spec + CapCut handoff (?topic=&caption=&images=&hashtags=)
 *   PUT  /api/v1/social/templates/:id
 *   DELETE /api/v1/social/templates/:id
 *   POST /api/v1/social/hashtags                 { topic } — real Tavily research, never invented hashtags
 *   POST /api/v1/social/uploads                  { videoName, videoSize?, videoType?, videoRef?, title?, caption?, hashtags?, targets[] }
 *   GET  /api/v1/social/uploads                  own uploads (with per-platform targets)
 *   GET  /api/v1/social/uploads/:id              one upload (with targets)
 *   POST /api/v1/social/uploads/:id/upload       { confirm: true } — REQUIRED; uploads to real platforms
 *   DELETE /api/v1/social/uploads/:id
 *   POST /api/v1/social/suggest-caption          { topic } — labelled suggestion, never the user's own words
 *   GET  /api/v1/social/youtube-quota            shared YouTube pool + your fair share for today (Pacific day), + byoc + planLimit
 *   POST /api/v1/social/youtube-projects         { label, clientId, clientSecret } — BYOC project (backlog §R)
 *   GET  /api/v1/social/youtube-projects         my BYOC projects (masked hints only, never the secret)
 *   DELETE /api/v1/social/youtube-projects/:id   delete one of my BYOC projects
 *   POST /api/v1/social/youtube-projects/:id/default  make one of my BYOC projects the default
 *
 * Refinement honesty: a template is only a STYLE (text style,
 * transitions, music, duration, 9:16) — the app builds a JSON
 * render spec from the user's own images, NOT a video file, and
 * hands the CapCut package to the user because CapCut has no public
 * automation API. A finished video the user made in CapCut is
 * accepted as a file reference only (name / size / type) — the bytes
 * are never stored on this server — and is uploaded to real
 * platforms only after a confirm, and only once OAuth is connected.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, resolveEmail, type SectionProps } from './_shared/SectionKit';

export interface SocialGate {
  status: string;
  approvalStatus: string;
  canPost: boolean;
  postMode: string;
  limits: string;
  honestNote: string;
  postingWired: boolean;
  platform: string;
  oauthScopes: string[];
  approvalRequired: string;
}

export interface SocialAccount {
  id: string;
  userEmail: string;
  platform: string;
  accountLabel: string;
  status: string;
  approvalStatus: string;
  oauthConnected: boolean;
  gate?: SocialGate;
}

export interface SocialAutomation {
  id: string;
  userEmail: string;
  accountId: string;
  title: string;
  topic: string;
  schedule: string;
  status: string;
  lastRunAt: number | null;
}

export interface SocialPlan {
  title: string;
  caption: string;
  script: string;
  voiceover: string;
  shotList: string[];
  checklist: string[];
  platform: string;
  platformLabel: string;
  videoRendered: boolean;
  posted: boolean;
  handoffNote: string;
}

export interface SocialPost {
  id: string;
  userEmail: string;
  accountId: string;
  automationId: string | null;
  title: string;
  caption: string;
  script: string;
  status: string;
  postedVia: string | null;
}

export interface SocialPlatformInfo {
  id: string;
  label: string;
  oauthScopes: string[];
  approvalRequired: string;
  postingModes: string[];
  limits: string;
  gateNote: string;
}

export interface SocialTemplate {
  id: string;
  userEmail: string;
  name: string;
  textStyle: string | null;
  transitions: string | null;
  music: string | null;
  durationSeconds: number | null;
  aspect: string;
}

export interface SocialRenderSpec {
  kind: string;
  aspect: string;
  durationSeconds: number;
  templateName: string | null;
  topic: string;
  caption: string;
  hashtags: string[];
  imageSequence: { ref: string; index: number; startSeconds: number; endSeconds: number; durationSeconds: number }[];
  textOverlays: { atSeconds: number; text: string; durationSeconds: number }[];
  textStyle: string | null;
  transitions: string | null;
  music: string | null;
  videoRendered: boolean;
  note: string;
}

export interface SocialCapCutPackage {
  kind: string;
  topic: string;
  images: string[];
  caption: string;
  hashtags: string[];
  templateInstructions: {
    textStyle: string | null;
    transitions: string | null;
    music: string | null;
    durationSeconds: number;
    aspect: string;
  };
  steps: string[];
  note: string;
}

export interface SocialUploadTarget {
  id: string;
  uploadId: string;
  platform: string;
  accountId: string;
  title: string | null;
  caption: string | null;
  hashtags: string[];
  status: string;
  platformUrl: string | null;
  platformId: string | null;
  error: string | null;
  privacyStatus: string | null;
}

export interface SocialUpload {
  id: string;
  userEmail: string;
  videoName: string;
  videoSize: number | null;
  videoType: string | null;
  videoRef: string | null;
  videoStoredOnServer: boolean;
  targets?: SocialUploadTarget[];
}

export interface SocialYoutubeProjectQuota {
  projectId: string;
  day: string;
  used: number;
  limit: number;
  remaining: number;
  resetsAt: string;
}

export interface SocialYoutubeProject {
  id: string;
  userEmail: string;
  label: string;
  clientId: string;
  clientSecretHint: string;
  isDefault: boolean;
  quota?: SocialYoutubeProjectQuota | null;
}

export interface SocialPanelProps extends SectionProps {}

const EMPTY_YOUTUBE_PROJECT_FORM = { label: '', clientId: '', clientSecret: '' };

const EMPTY_ACCOUNT_FORM = { platform: 'tiktok', accountLabel: '', accountType: '' };
const EMPTY_AUTOMATION_FORM = { accountId: '', title: '', topic: '', schedule: 'daily' };
const EMPTY_TEMPLATE_FORM = { name: '', textStyle: '', transitions: '', music: '', durationSeconds: '60', aspect: '9:16' };
const EMPTY_DAILY_FORM = { accountId: '', templateId: '', images: '', topic: '' };
const EMPTY_UPLOAD_FORM = { videoName: '', title: '', caption: '', hashtags: '', tiktok: false, instagram: false, youtube: false };

export function SocialPanel({
  userEmail,
  baseUrl = getApiBaseUrl(),
  csrfToken,
  fetchFn,
  skipInitialLoad = false,
}: SocialPanelProps) {
  const email = resolveEmail(userEmail);
  const [platforms, setPlatforms] = useState<SocialPlatformInfo[]>([]);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [automations, setAutomations] = useState<SocialAutomation[]>([]);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [templates, setTemplates] = useState<SocialTemplate[]>([]);
  const [uploads, setUploads] = useState<SocialUpload[]>([]);
  const [freeQuotas, setFreeQuotas] = useState<Record<string, string> | null>(null);
  const [youtubeQuota, setYoutubeQuota] = useState<{
    day: string; systemUsed: number; systemLimit: number; systemRemaining: number;
    clientUsed: number; clientCap: number; clientRemaining: number; resetsAt: string;
    quotaIncreaseNote: string;
    byoc?: { activeProjectLabel: string; activeProjectId: string | null; project: SocialYoutubeProjectQuota | null; note: string };
    planLimit?: { planId: string | null; planName: string | null; limit: number | null; usedToday: number; remaining: number | null; day: string; note: string };
  } | null>(null);
  const [youtubeProjects, setYoutubeProjects] = useState<SocialYoutubeProject[]>([]);
  const [platformQuotas, setPlatformQuotas] = useState<{
    day: string;
    quotas: {
      platform: string;
      label: string;
      paid: boolean;
      hardCap: number | null;
      effectiveLimit: number | null;
      effectiveFrom: string;
      used: number;
      remaining: number | null;
      window: string;
    }[];
  } | null>(null);
  const [youtubeProjectForm, setYoutubeProjectForm] = useState(EMPTY_YOUTUBE_PROJECT_FORM);
  const [savingYoutubeProject, setSavingYoutubeProject] = useState(false);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accountForm, setAccountForm] = useState(EMPTY_ACCOUNT_FORM);
  const [automationForm, setAutomationForm] = useState(EMPTY_AUTOMATION_FORM);
  const [templateForm, setTemplateForm] = useState(EMPTY_TEMPLATE_FORM);
  const [dailyForm, setDailyForm] = useState(EMPTY_DAILY_FORM);
  const [uploadForm, setUploadForm] = useState(EMPTY_UPLOAD_FORM);
  const [selectedFile, setSelectedFile] = useState<{ name: string; size: number; type: string } | null>(null);
  const [savingAccount, setSavingAccount] = useState(false);
  const [savingAutomation, setSavingAutomation] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [savingUpload, setSavingUpload] = useState(false);
  const [confirmRunId, setConfirmRunId] = useState<string | null>(null);
  const [confirmUploadId, setConfirmUploadId] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [lastPlan, setLastPlan] = useState<SocialPlan | null>(null);
  const [dailyRenderSpec, setDailyRenderSpec] = useState<SocialRenderSpec | null>(null);
  const [dailyCapCut, setDailyCapCut] = useState<SocialCapCutPackage | null>(null);
  const [dailyHashtags, setDailyHashtags] = useState<{ tag: string; source: string }[] | null>(null);
  const [dailyHashtagNote, setDailyHashtagNote] = useState<string | null>(null);
  const [lastUploadResults, setLastUploadResults] = useState<{ platform: string; status: string; url: string | null; error: string | null }[] | null>(null);
  const [suggestedCaption, setSuggestedCaption] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const [platformsRes, accountsRes, automationsRes, postsRes, templatesRes, uploadsRes, youtubeQuotaRes, youtubeProjectsRes, platformQuotasRes] = await Promise.all([
        doFetch(`${baseUrl}/social/platforms`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/social/accounts`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/social/automations`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/social/posts`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/social/templates`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/social/uploads`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/social/youtube-quota`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/social/youtube-projects`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/social/quotas`, { headers: authHeaders(csrfToken, 'GET') }),
      ]);
      const platformsBody = await readBody(platformsRes);
      const accountsBody = await readBody(accountsRes);
      const automationsBody = await readBody(automationsRes);
      const postsBody = await readBody(postsRes);
      const templatesBody = await readBody(templatesRes);
      const uploadsBody = await readBody(uploadsRes);
      const youtubeQuotaBody = await readBody(youtubeQuotaRes);
      const youtubeProjectsBody = await readBody(youtubeProjectsRes);
      const platformQuotasBody = await readBody(platformQuotasRes);
      if (platformsRes.ok) {
        setPlatforms(Array.isArray(platformsBody?.platforms) ? platformsBody.platforms : []);
        if (platformsBody?.freeQuotas && typeof platformsBody.freeQuotas === 'object') setFreeQuotas(platformsBody.freeQuotas);
      }
      if (!accountsRes.ok) {
        setError(accountsBody?.error?.message ?? 'Social accounts load nahi ho sake.');
      } else {
        setAccounts(Array.isArray(accountsBody?.accounts) ? accountsBody.accounts : []);
      }
      if (automationsRes.ok) setAutomations(Array.isArray(automationsBody?.automations) ? automationsBody.automations : []);
      if (postsRes.ok) setPosts(Array.isArray(postsBody?.posts) ? postsBody.posts : []);
      if (templatesRes.ok) setTemplates(Array.isArray(templatesBody?.templates) ? templatesBody.templates : []);
      if (uploadsRes.ok) setUploads(Array.isArray(uploadsBody?.uploads) ? uploadsBody.uploads : []);
      if (youtubeQuotaRes.ok && typeof youtubeQuotaBody?.systemLimit === 'number') setYoutubeQuota(youtubeQuotaBody);
      if (youtubeProjectsRes.ok) setYoutubeProjects(Array.isArray(youtubeProjectsBody?.projects) ? youtubeProjectsBody.projects : []);
      if (platformQuotasRes.ok && Array.isArray(platformQuotasBody?.quotas)) setPlatformQuotas(platformQuotasBody);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function addAccount() {
    if (!accountForm.accountLabel.trim()) {
      setError('Account label likhain (jaise: "Mera TikTok").');
      return;
    }
    setSavingAccount(true);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      // NOTE: platform + label ONLY. No password field exists anywhere
      // in this panel — accounts connect via OAuth only.
      const body: Record<string, string> = {
        platform: accountForm.platform,
        accountLabel: accountForm.accountLabel.trim(),
      };
      if (accountForm.accountType) body.accountType = accountForm.accountType;
      const res = await doFetch(`${baseUrl}/social/accounts`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify(body),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Account add nahi ho saka.');
        return;
      }
      setAccountForm(EMPTY_ACCOUNT_FORM);
      setNotice('Account add ho gaya — status not_connected hai, OAuth se connect karna baad mein ho ga (developer apps setup ke baad).');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSavingAccount(false);
    }
  }

  async function removeAccount(id: string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/social/accounts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      if (res.ok) await load();
      else setError((await readBody(res))?.error?.message ?? 'Account delete nahi ho saka.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function addAutomation() {
    if (!automationForm.accountId) {
      setError('Pehle account select karain.');
      return;
    }
    if (!automationForm.title.trim() || !automationForm.topic.trim()) {
      setError('Automation ka title aur topic likhain.');
      return;
    }
    setSavingAutomation(true);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/social/automations`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({
          accountId: automationForm.accountId,
          title: automationForm.title.trim(),
          topic: automationForm.topic.trim(),
          schedule: automationForm.schedule,
        }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Automation create nahi ho saki.');
        return;
      }
      setAutomationForm(EMPTY_AUTOMATION_FORM);
      setNotice('Automation ban gayi — run karne par plan tayyar ho ga, kuch post nahi ho ga.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSavingAutomation(false);
    }
  }

  async function removeAutomation(id: string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/social/automations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      if (res.ok) await load();
      else setError((await readBody(res))?.error?.message ?? 'Automation delete nahi ho saki.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function toggleAutomation(a: SocialAutomation) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/social/automations/${encodeURIComponent(a.id)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ status: a.status === 'active' ? 'paused' : 'active' }),
      });
      if (res.ok) await load();
      else setError((await readBody(res))?.error?.message ?? 'Automation update nahi ho saki.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function runAutomation(id: string) {
    setRunningId(id);
    setConfirmRunId(null);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/social/automations/${encodeURIComponent(id)}/run`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ confirm: true }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Automation run nahi ho saki.');
        return;
      }
      setLastPlan(data?.plan ?? null);
      setNotice('Plan tayyar hai — video abhi render nahi hui aur kuch post nahi hua. Neeche script / caption dekhain aur khud post karain.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setRunningId(null);
    }
  }

  async function handoffPost(id: string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/social/posts/${encodeURIComponent(id)}/handoff`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({}),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Handoff nahi ho saka.');
        return;
      }
      setNotice('Post handed off — plan aap ke paas hai, ab aap khud one-tap post kar sakte hain.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function addTemplate() {
    if (!templateForm.name.trim()) {
      setError('Template ka naam likhain (jaise: "Daily Salam").');
      return;
    }
    const duration = Number(templateForm.durationSeconds);
    if (!Number.isFinite(duration) || duration <= 0) {
      setError('Duration aik positive number hona chahiye (seconds mein).');
      return;
    }
    setSavingTemplate(true);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/social/templates`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({
          name: templateForm.name.trim(),
          textStyle: templateForm.textStyle.trim() || null,
          transitions: templateForm.transitions.trim() || null,
          music: templateForm.music.trim() || null,
          durationSeconds: duration,
          aspect: '9:16',
        }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Template create nahi ho saka.');
        return;
      }
      setTemplateForm(EMPTY_TEMPLATE_FORM);
      setNotice('Template ban gaya — ye sirf aik style hai, video file nahi.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSavingTemplate(false);
    }
  }

  async function removeTemplate(id: string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/social/templates/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      if (res.ok) await load();
      else setError((await readBody(res))?.error?.message ?? 'Template delete nahi ho saka.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  /** Daily TikTok post: render spec + researched hashtags + CapCut handoff for one template. */
  async function buildDailyPost() {
    if (!dailyForm.templateId) {
      setError('Pehle template select karain.');
      return;
    }
    const images = dailyForm.images.split(',').map((v) => v.trim()).filter(Boolean);
    if (images.length === 0) {
      setError('Apni images ke references likhain (comma se alag karain) — images kabhi invent nahi ki jati.');
      return;
    }
    if (!dailyForm.topic.trim()) {
      setError('Topic likhain.');
      return;
    }
    setError(null);
    setNotice(null);
    setDailyRenderSpec(null);
    setDailyCapCut(null);
    setDailyHashtags(null);
    setDailyHashtagNote(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const params = new URLSearchParams({
        topic: dailyForm.topic.trim(),
        images: images.join(','),
      });
      const res = await doFetch(
        `${baseUrl}/social/templates/${encodeURIComponent(dailyForm.templateId)}/capcut-package?${params.toString()}`,
        { headers: authHeaders(csrfToken, 'GET') },
      );
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'CapCut handoff nahi ban saka.');
        return;
      }
      setDailyRenderSpec(data?.renderSpec ?? null);
      setDailyCapCut(data?.capcutPackage ?? null);
      // Hashtag research: real Tavily search only — never invented.
      const tagRes = await doFetch(`${baseUrl}/social/hashtags`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ topic: dailyForm.topic.trim() }),
      });
      const tagData = await readBody(tagRes);
      if (tagRes.ok && Array.isArray(tagData?.hashtags)) {
        setDailyHashtags(tagData.hashtags);
        if (!tagData.found) setDailyHashtagNote(tagData.note ?? 'No hashtags found — none were invented.');
      } else {
        setDailyHashtagNote(tagData?.note ?? tagData?.error?.message ?? 'Hashtag research nahi ho saki — koi hashtag invent nahi kiya gaya.');
      }
      setNotice('Render spec + CapCut handoff tayyar hai — ye JSON plan hai, video file nahi. CapCut mein style khud apply karain.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function suggestCaptionForUpload() {
    if (!uploadForm.title.trim() && !dailyForm.topic.trim()) {
      setError('Pehle title ya topic likhain.');
      return;
    }
    setError(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/social/suggest-caption`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ topic: uploadForm.title.trim() || dailyForm.topic.trim() }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Caption suggestion nahi mil saki.');
        return;
      }
      setSuggestedCaption(data?.caption ?? null);
      setNotice('Ye sirf aik SUGGESTED caption hai — post karne se pehle edit karain. Ye aap ke apne alfaaz nahi hain jab tak aap approve na karain.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function suggestHashtagsForUpload() {
    if (!uploadForm.title.trim()) {
      setError('Pehle title likhain.');
      return;
    }
    setError(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/social/hashtags`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ topic: uploadForm.title.trim() }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Hashtag research nahi ho saki.');
        return;
      }
      if (data?.found && Array.isArray(data.hashtags)) {
        setUploadForm({ ...uploadForm, hashtags: data.hashtags.map((h: { tag: string }) => h.tag).join(' ') });
        setNotice('Hashtags asli search results se mile hain — har aik ka source server par mojood hai.');
      } else {
        setDailyHashtagNote(data?.note ?? 'No hashtags found — none were invented.');
        setNotice(data?.note ?? 'No hashtags found — none were invented.');
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  /** Add a user-provided finished video (file reference only — bytes never stored on the server). */
  async function addUpload() {
    if (!selectedFile) {
      setError('Pehle apni tayyar video file select karain (CapCut se banayi hui).');
      return;
    }
    const targets: { platform: string; accountId: string }[] = [];
    for (const platform of ['tiktok', 'instagram', 'youtube'] as const) {
      if (uploadForm[platform]) {
        const account = accounts.find((a) => a.platform === platform);
        if (!account) {
          setError(`'${platform}' ke liye pehle account add karain.`);
          return;
        }
        targets.push({ platform, accountId: account.id });
      }
    }
    if (targets.length === 0) {
      setError('Kam se kam aik target platform select karain (TikTok, Instagram ya YouTube).');
      return;
    }
    setSavingUpload(true);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/social/uploads`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({
          videoName: selectedFile.name,
          videoSize: selectedFile.size,
          videoType: selectedFile.type,
          videoRef: selectedFile.name,
          title: uploadForm.title.trim() || selectedFile.name,
          caption: suggestedCaption ?? uploadForm.caption.trim(),
          hashtags: uploadForm.hashtags.split(/[\s,]+/).filter(Boolean),
          targets,
        }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Upload add nahi ho saka.');
        return;
      }
      setUploadForm(EMPTY_UPLOAD_FORM);
      setSelectedFile(null);
      setSuggestedCaption(null);
      setNotice('Upload add ho gaya — sirf file ka reference save hua hai, video bytes server par store nahi hote. Upload karne ke liye confirm karain.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSavingUpload(false);
    }
  }

  async function uploadVideo(id: string) {
    setUploadingId(id);
    setConfirmUploadId(null);
    setError(null);
    setNotice(null);
    setLastUploadResults(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/social/uploads/${encodeURIComponent(id)}/upload`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ confirm: true }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Upload nahi ho saka.');
        return;
      }
      setLastUploadResults(Array.isArray(data?.results) ? data.results : []);
      setNotice(data?.message ?? 'Upload koshish mukammal — neeche har platform ka result dekhain.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setUploadingId(null);
    }
  }

  // ---- YouTube projects (BYOC, backlog §R) ----
  // Add your own Google Cloud project (client ID + client secret)
  // to get your own 100 YouTube uploads/day, separate from the
  // shared pool. The secret is sent once and stored encrypted on
  // the server — it is never shown back (only a masked hint).
  async function addYoutubeProject() {
    if (!youtubeProjectForm.label.trim()) {
      setError('Project label likhain (jaise: "Mera YouTube project").');
      return;
    }
    if (!youtubeProjectForm.clientId.trim() || !youtubeProjectForm.clientSecret.trim()) {
      setError('Client ID aur client secret dono likhain — ye Google Cloud project ke OAuth credentials hain.');
      return;
    }
    setSavingYoutubeProject(true);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/social/youtube-projects`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({
          label: youtubeProjectForm.label.trim(),
          clientId: youtubeProjectForm.clientId.trim(),
          clientSecret: youtubeProjectForm.clientSecret.trim(),
        }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'YouTube project add nahi ho saka.');
        return;
      }
      setYoutubeProjectForm(EMPTY_YOUTUBE_PROJECT_FORM);
      setNotice(data?.note ?? 'YouTube project add ho gaya.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSavingYoutubeProject(false);
    }
  }

  async function deleteYoutubeProject(id: string) {
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/social/youtube-projects/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'YouTube project delete nahi ho saka.');
        return;
      }
      setNotice('YouTube project delete ho gaya.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function setDefaultYoutubeProject(id: string) {
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/social/youtube-projects/${encodeURIComponent(id)}/default`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({}),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Default project set nahi ho saka.');
        return;
      }
      setNotice(data?.message ?? 'Default YouTube project set ho gaya.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function removeUpload(id: string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/social/uploads/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      if (res.ok) await load();
      else setError((await readBody(res))?.error?.message ?? 'Upload delete nahi ho saka.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  const selectedPlatform = platforms.find((p) => p.id === accountForm.platform);

  return (
    <section aria-label="Social accounts and automation" data-testid="social-panel">
      <h2>Social Accounts &amp; Automation</h2>
      <p>
        Apne TikTok, Instagram, YouTube, website aur CapCut accounts
        connect karain aur agent se daily video plan banwayen. Accounts
        sirf OAuth se connect hote hain — password kabhi nahi manga jata.
        Posting abhi wired nahi hai: agent plan tayyar karta hai, aap
        khud post karte hain.
      </p>
      {loading ? <p>Loading social accounts…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}

      <h3>Platform rules (honest gates)</h3>
      {platforms.length === 0 && !loading ? <p>Platform rules load nahi ho sake.</p> : null}
      <ul>
        {platforms.map((p) => (
          <li key={p.id}>
            <strong>{p.label}</strong> — {p.gateNote}
            {p.limits ? ` Limits: ${p.limits}` : ''}
          </li>
        ))}
      </ul>

      <h3>My accounts</h3>
      {accounts.length === 0 && !loading ? (
        <p>Koi social account connect nahi hai — neeche se add karain.</p>
      ) : null}
      <ul>
        {accounts.map((a) => (
          <li key={a.id}>
            <strong>{a.accountLabel}</strong> ({a.platform}) — status: {a.status}
            {a.approvalStatus ? ` — approval: ${a.approvalStatus}` : ''}
            {a.oauthConnected ? ' — OAuth connected' : ' — OAuth not connected'}
            {a.gate ? (
              <>
                <br />
                <span>{a.gate.honestNote}</span>
                {a.gate.postMode !== 'none' && a.gate.postMode !== 'prep_only' ? (
                  <>
                    <br />
                    <span>Post mode: {a.gate.postMode}</span>
                  </>
                ) : null}
              </>
            ) : null}
            {' '}
            <button type="button" onClick={() => void removeAccount(a.id)}>Delete</button>
          </li>
        ))}
      </ul>

      <div>
        <h3>Add an account</h3>
        <p>Only the platform and a label are needed.</p>
        <label>
          Platform
          <select value={accountForm.platform} onChange={(e) => setAccountForm({ ...accountForm, platform: e.target.value, accountType: '' })}>
            {(platforms.length ? platforms : [
              { id: 'tiktok', label: 'TikTok' },
              { id: 'instagram', label: 'Instagram' },
              { id: 'youtube', label: 'YouTube' },
              { id: 'website', label: 'Website' },
              { id: 'capcut', label: 'CapCut' },
            ] as SocialPlatformInfo[]).map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </label>
        {accountForm.platform === 'instagram' ? (
          <label>
            Account type
            <select value={accountForm.accountType} onChange={(e) => setAccountForm({ ...accountForm, accountType: e.target.value })}>
              <option value="">Select…</option>
              <option value="business">Business</option>
              <option value="creator">Creator</option>
              <option value="personal">Personal (cannot publish via API)</option>
            </select>
          </label>
        ) : null}
        <label>
          Account label
          <input type="text" value={accountForm.accountLabel} onChange={(e) => setAccountForm({ ...accountForm, accountLabel: e.target.value })} placeholder='Jaise: "Mera TikTok"' />
        </label>
        {selectedPlatform ? <p>{selectedPlatform.gateNote}</p> : null}
        <button type="button" onClick={() => void addAccount()} disabled={savingAccount}>
          {savingAccount ? 'Adding…' : 'Add account'}
        </button>
      </div>

      <h3>Automations</h3>
      {automations.length === 0 && !loading ? <p>Koi automation nahi hai.</p> : null}
      <ul>
        {automations.map((a) => (
          <li key={a.id}>
            <strong>{a.title}</strong> — topic: {a.topic} — {a.schedule} — {a.status}
            {a.lastRunAt ? ` — last run: ${new Date(a.lastRunAt).toLocaleString()}` : ''}
            {' '}
            {confirmRunId === a.id ? (
              <>
                <button type="button" onClick={() => void runAutomation(a.id)} disabled={runningId === a.id}>
                  {runningId === a.id ? 'Preparing…' : 'Yes, prepare the plan (nothing will be posted)'}
                </button>
                {' '}
                <button type="button" onClick={() => setConfirmRunId(null)}>Cancel</button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirmRunId(a.id)} disabled={a.status !== 'active'}>
                {a.status !== 'active' ? 'Paused' : 'Run now'}
              </button>
            )}
            {' '}
            <button type="button" onClick={() => void toggleAutomation(a)}>
              {a.status === 'active' ? 'Pause' : 'Resume'}
            </button>
            {' '}
            <button type="button" onClick={() => void removeAutomation(a.id)}>Delete</button>
          </li>
        ))}
      </ul>

      <div>
        <h3>Create an automation</h3>
        <label>
          Account
          <select value={automationForm.accountId} onChange={(e) => setAutomationForm({ ...automationForm, accountId: e.target.value })}>
            <option value="">Select an account…</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.accountLabel} ({a.platform})</option>
            ))}
          </select>
        </label>
        <label>
          Title
          <input type="text" value={automationForm.title} onChange={(e) => setAutomationForm({ ...automationForm, title: e.target.value })} placeholder="Daily Islamic reminder video" />
        </label>
        <label>
          Topic
          <input type="text" value={automationForm.topic} onChange={(e) => setAutomationForm({ ...automationForm, topic: e.target.value })} placeholder="Topic, jaise: Fajr ki fazilat" />
        </label>
        <label>
          Schedule
          <select value={automationForm.schedule} onChange={(e) => setAutomationForm({ ...automationForm, schedule: e.target.value })}>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </label>
        <button type="button" onClick={() => void addAutomation()} disabled={savingAutomation}>
          {savingAutomation ? 'Creating…' : 'Create automation'}
        </button>
      </div>

      {lastPlan ? (
        <div>
          <h3>Prepared plan — {lastPlan.title}</h3>
          <p>{lastPlan.handoffNote}</p>
          <p><strong>Caption:</strong> {lastPlan.caption}</p>
          <p><strong>Script / voiceover:</strong></p>
          <pre>{lastPlan.script}</pre>
          <p><strong>Shot list:</strong></p>
          <ul>
            {lastPlan.shotList.map((shot, i) => (<li key={i}>{shot}</li>))}
          </ul>
          <p><strong>Posting checklist:</strong></p>
          <ul>
            {lastPlan.checklist.map((item, i) => (<li key={i}>{item}</li>))}
          </ul>
          <p>Video rendered: no. Posted: no — post it yourself.</p>
        </div>
      ) : null}

      <h3>Prepared posts</h3>
      {posts.length === 0 && !loading ? <p>Koi prepared post nahi hai.</p> : null}
      <ul>
        {posts.map((p) => (
          <li key={p.id}>
            <strong>{p.title}</strong> — {p.status}
            <br />
            <span>{p.caption}</span>
            {p.status === 'prepared' ? (
              <>
                {' '}
                <button type="button" onClick={() => void handoffPost(p.id)}>Hand off (I will post it myself)</button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      <h3>Templates</h3>
      <p>
        Template sirf aik style hai (text style, transitions, music, duration, 9:16) — is se app aap ki apni
        images se aik JSON render spec banata hai, video file nahi. CapCut ka template agent khud apply nahi kar
        sakta (CapCut ki koi public automation API nahi hai) — aap ko CapCut handoff package milta hai.
      </p>
      {freeQuotas ? (
        <p>Free posting quotas — YouTube: {freeQuotas.youtube}, TikTok: {freeQuotas.tiktok}, Instagram: {freeQuotas.instagram}. Posting APIs free hain — sirf aik dafa OAuth connect karna hota hai.</p>
      ) : null}
      {templates.length === 0 && !loading ? <p>Koi template nahi hai.</p> : null}
      <ul>
        {templates.map((t) => (
          <li key={t.id}>
            <strong>{t.name}</strong> — {t.aspect}
            {t.durationSeconds ? ` — ${t.durationSeconds}s` : ''}
            {t.textStyle ? ` — text: ${t.textStyle}` : ''}
            {t.transitions ? ` — transitions: ${t.transitions}` : ''}
            {t.music ? ` — music: ${t.music}` : ''}
            {' '}
            <button type="button" onClick={() => void removeTemplate(t.id)}>Delete</button>
          </li>
        ))}
      </ul>
      <div>
        <h3>Create a template</h3>
        <label>
          Name
          <input type="text" value={templateForm.name} onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })} placeholder='Jaise: "Daily Salam"' />
        </label>
        <label>
          Text style
          <input type="text" value={templateForm.textStyle} onChange={(e) => setTemplateForm({ ...templateForm, textStyle: e.target.value })} placeholder="Jaise: bold white, bottom centre" />
        </label>
        <label>
          Transitions
          <input type="text" value={templateForm.transitions} onChange={(e) => setTemplateForm({ ...templateForm, transitions: e.target.value })} placeholder="Jaise: fade, slide" />
        </label>
        <label>
          Music
          <input type="text" value={templateForm.music} onChange={(e) => setTemplateForm({ ...templateForm, music: e.target.value })} placeholder="Music track ka naam" />
        </label>
        <label>
          Duration (seconds)
          <input type="number" min="1" value={templateForm.durationSeconds} onChange={(e) => setTemplateForm({ ...templateForm, durationSeconds: e.target.value })} />
        </label>
        <p>Aspect: 9:16 (vertical short video only).</p>
        <button type="button" onClick={() => void addTemplate()} disabled={savingTemplate}>
          {savingTemplate ? 'Creating…' : 'Create template'}
        </button>
      </div>

      <h3>Daily TikTok post</h3>
      <p>
        Account + template + apni images + topic select karain — agent render spec (JSON plan, video file nahi),
        asli search se hashtags aur CapCut handoff package banaye ga. CapCut mein style khud apply karain, export
        karain aur TikTok par upload karain.
      </p>
      <div>
        <label>
          Account
          <select value={dailyForm.accountId} onChange={(e) => setDailyForm({ ...dailyForm, accountId: e.target.value })}>
            <option value="">Select an account…</option>
            {accounts.filter((a) => a.platform === 'tiktok').map((a) => (
              <option key={a.id} value={a.id}>{a.accountLabel} (TikTok)</option>
            ))}
          </select>
        </label>
        <label>
          Template
          <select value={dailyForm.templateId} onChange={(e) => setDailyForm({ ...dailyForm, templateId: e.target.value })}>
            <option value="">Select a template…</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.name} ({t.aspect}, {t.durationSeconds ?? '?'}s)</option>
            ))}
          </select>
        </label>
        <label>
          My images (comma-separated references — apni images, kabhi invent nahi ki jati)
          <input type="text" value={dailyForm.images} onChange={(e) => setDailyForm({ ...dailyForm, images: e.target.value })} placeholder="salam-1.jpg, salam-2.jpg" />
        </label>
        <label>
          Topic
          <input type="text" value={dailyForm.topic} onChange={(e) => setDailyForm({ ...dailyForm, topic: e.target.value })} placeholder="Jaise: Daily Salam" />
        </label>
        <button type="button" onClick={() => void buildDailyPost()}>Build render spec + CapCut handoff</button>
      </div>
      {dailyRenderSpec ? (
        <div>
          <h3>Render spec — {dailyRenderSpec.templateName ?? 'template'}</h3>
          <p>{dailyRenderSpec.note}</p>
          <p>Aspect: {dailyRenderSpec.aspect} — duration: {dailyRenderSpec.durationSeconds}s — video rendered: no.</p>
          <p><strong>Image sequence:</strong></p>
          <ul>
            {dailyRenderSpec.imageSequence.map((img) => (
              <li key={img.index}>{img.ref} — {img.startSeconds}s to {img.endSeconds}s</li>
            ))}
          </ul>
          <p>Text style: {dailyRenderSpec.textStyle ?? '—'} — transitions: {dailyRenderSpec.transitions ?? '—'} — music: {dailyRenderSpec.music ?? '—'}</p>
        </div>
      ) : null}
      {dailyHashtags ? (
        <div>
          <h3>Researched hashtags</h3>
          {dailyHashtags.length === 0 ? <p>{dailyHashtagNote ?? 'No hashtags found — none were invented.'}</p> : null}
          <ul>
            {dailyHashtags.map((h) => (
              <li key={h.tag}>{h.tag} — source: {h.source}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {dailyHashtagNote && !dailyHashtags ? <p>{dailyHashtagNote}</p> : null}
      {dailyCapCut ? (
        <div>
          <h3>CapCut handoff package</h3>
          <p>{dailyCapCut.note}</p>
          <p><strong>Caption:</strong> {dailyCapCut.caption || '—'}</p>
          <p><strong>Hashtags:</strong> {dailyCapCut.hashtags.join(' ') || '—'}</p>
          <p><strong>Template style to apply in CapCut:</strong> text: {dailyCapCut.templateInstructions.textStyle ?? '—'}; transitions: {dailyCapCut.templateInstructions.transitions ?? '—'}; music: {dailyCapCut.templateInstructions.music ?? '—'}; duration: {dailyCapCut.templateInstructions.durationSeconds}s; aspect: {dailyCapCut.templateInstructions.aspect}</p>
          <ol>
            {dailyCapCut.steps.map((step, i) => (<li key={i}>{step}</li>))}
          </ol>
        </div>
      ) : null}

      <h3>Upload my video</h3>
      <p>
        Apni tayyar video (CapCut mein khud banayi hui) select karain — sirf file ka naam / size / type save hota
        hai, video bytes server par store nahi hote. Confirm karne par agent asli platform APIs se upload karta
        hai — bina OAuth token ke har target honestly fail ho ga; koi post fake nahi ki jati.
      </p>
      {youtubeQuota ? (
        <div>
          <p>
            <strong>YouTube quota today ({youtubeQuota.day}):</strong> system {youtubeQuota.systemUsed}/{youtubeQuota.systemLimit} used
            ({youtubeQuota.systemRemaining} left) — the whole system shares ONE pool of 100 uploads/day, NOT per
            client. Your fair share: {youtubeQuota.clientUsed}/{youtubeQuota.clientCap} used ({youtubeQuota.clientRemaining} left).
            Resets {youtubeQuota.resetsAt}. Agar limit khatam ho jaye to upload queue ho jata hai aur agle din upload hota hai.
          </p>
          <p>{youtubeQuota.quotaIncreaseNote}</p>
          {youtubeQuota.byoc ? (
            <p>
              <strong>Active YouTube project:</strong> {youtubeQuota.byoc.activeProjectLabel === 'shared' ? 'Shared project' : youtubeQuota.byoc.activeProjectLabel}
              {youtubeQuota.byoc.project ? ` — ${youtubeQuota.byoc.project.used}/${youtubeQuota.byoc.project.limit} used today (own 100/day, resets ${youtubeQuota.byoc.project.resetsAt})` : ''}
              {' — '}{youtubeQuota.byoc.note}
            </p>
          ) : null}
          {youtubeQuota.planLimit ? (
            <p>
              <strong>Your plan limit today:</strong>{' '}
              {youtubeQuota.planLimit.limit === null
                ? 'no plan assigned — no plan upload limit; only the platform caps apply.'
                : `${youtubeQuota.planLimit.planName ?? 'Your plan'} allows ${youtubeQuota.planLimit.limit} uploads per day (all platforms) — used ${youtubeQuota.planLimit.usedToday} today (${youtubeQuota.planLimit.remaining ?? 0} left). Aap ke plan mein rozana ${youtubeQuota.planLimit.limit} uploads hain.`}
            </p>
          ) : null}
        </div>
      ) : null}
      {platformQuotas ? (
        <div>
          <p>
            <strong>Your daily limits today ({platformQuotas.day}):</strong> har platform ki limit alag hai —
            admin set karta hai (plan limit, global limit, ya aap ke liye alag limit). Limit khatam ho to upload
            nahi hota — kal phir koshish karein.
          </p>
          <ul>
            {platformQuotas.quotas.map((q) => (
              <li key={q.platform}>
                {q.label}
                {q.paid ? ' (PAID)' : ''}: {q.effectiveLimit === null ? 'no admin limit' : `${q.used}/${q.effectiveLimit} used (${q.remaining ?? 0} left)`}
                {q.effectiveLimit === null ? ' — sirf platform ki apni rate limits lagti hain' : ` — via ${q.effectiveFrom} (${q.window})`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <h3>YouTube projects (BYOC)</h3>
      <p>
        Apna Google Cloud project add karain to YouTube uploads aap ki apni 100/day quota use karein ge — shared
        pool se alag, fair-share cap ke baghair. Client secret encrypt kar ke save hota hai aur kabhi wapas nahi
        dikhaya jata (sirf masked hint). Plan limit phir bhi lagti hai — BYOC shared-pool ka masla hal karta hai,
        plan limit nahi. Shared project par rehne ke liye kuch na karain: limit khatam ho to upload queue ho jata
        hai aur agle Pacific din upload hota hai.
      </p>
      <div>
        <label>
          Project label
          <input type="text" value={youtubeProjectForm.label} onChange={(e) => setYoutubeProjectForm({ ...youtubeProjectForm, label: e.target.value })} placeholder="Mera YouTube project" />
        </label>
        <label>
          Client ID
          <input type="text" value={youtubeProjectForm.clientId} onChange={(e) => setYoutubeProjectForm({ ...youtubeProjectForm, clientId: e.target.value })} placeholder="....apps.googleusercontent.com" />
        </label>
        <label>
          Client secret
          <input type="password" value={youtubeProjectForm.clientSecret} onChange={(e) => setYoutubeProjectForm({ ...youtubeProjectForm, clientSecret: e.target.value })} placeholder="Client secret (encrypted at rest)" autoComplete="off" />
        </label>
        <button type="button" onClick={() => void addYoutubeProject()} disabled={savingYoutubeProject}>
          {savingYoutubeProject ? 'Adding…' : 'Add YouTube project'}
        </button>
      </div>
      {youtubeProjects.length === 0 && !loading ? <p>Koi YouTube project nahi hai — shared project use ho raha hai.</p> : null}
      <ul>
        {youtubeProjects.map((p) => (
          <li key={p.id}>
            <strong>{p.label}</strong>
            {p.isDefault ? ' — default' : ''}
            {` — client ID: ${p.clientId}`}
            {` — secret: ${p.clientSecretHint}`}
            {p.quota ? ` — quota today: ${p.quota.used}/${p.quota.limit} used (${p.quota.remaining} left, resets ${p.quota.resetsAt})` : ''}
            {' '}
            {!p.isDefault ? (
              <>
                <button type="button" onClick={() => void setDefaultYoutubeProject(p.id)}>Make default</button>
                {' '}
              </>
            ) : null}
            <button type="button" onClick={() => void deleteYoutubeProject(p.id)}>Delete</button>
          </li>
        ))}
      </ul>
      <div>
        <label>
          Finished video file
          <input
            type="file"
            accept="video/*"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              setSelectedFile(file ? { name: file.name, size: file.size, type: file.type } : null);
              if (file) setUploadForm({ ...uploadForm, videoName: file.name });
            }}
          />
        </label>
        {selectedFile ? (
          <p>Selected: {selectedFile.name} ({selectedFile.size} bytes, {selectedFile.type || 'unknown type'}) — sirf reference save ho ga, bytes server par nahi.</p>
        ) : null}
        <label>
          Title
          <input type="text" value={uploadForm.title} onChange={(e) => setUploadForm({ ...uploadForm, title: e.target.value })} placeholder="Video ka title" />
        </label>
        <label>
          Caption
          <input type="text" value={uploadForm.caption} onChange={(e) => setUploadForm({ ...uploadForm, caption: e.target.value })} placeholder="Caption (optional)" />
        </label>
        <button type="button" onClick={() => void suggestCaptionForUpload()}>Suggest a caption</button>
        {' '}
        <button type="button" onClick={() => void suggestHashtagsForUpload()}>Suggest hashtags (real search)</button>
        {suggestedCaption ? <p><strong>Suggested caption (edit before posting):</strong> {suggestedCaption}</p> : null}
        <label>
          Hashtags
          <input type="text" value={uploadForm.hashtags} onChange={(e) => setUploadForm({ ...uploadForm, hashtags: e.target.value })} placeholder="#salam #daily" />
        </label>
        <p>Target platforms:</p>
        <label>
          <input type="checkbox" checked={uploadForm.tiktok} onChange={(e) => setUploadForm({ ...uploadForm, tiktok: e.target.checked })} />
          TikTok
        </label>
        <label>
          <input type="checkbox" checked={uploadForm.instagram} onChange={(e) => setUploadForm({ ...uploadForm, instagram: e.target.checked })} />
          Instagram
        </label>
        <label>
          <input type="checkbox" checked={uploadForm.youtube} onChange={(e) => setUploadForm({ ...uploadForm, youtube: e.target.checked })} />
          YouTube
        </label>
        <button type="button" onClick={() => void addUpload()} disabled={savingUpload}>
          {savingUpload ? 'Adding…' : 'Add upload'}
        </button>
      </div>
      {uploads.length === 0 && !loading ? <p>Koi upload nahi hai.</p> : null}
      <ul>
        {uploads.map((u) => (
          <li key={u.id}>
            <strong>{u.videoName}</strong>
            {u.videoRef ? ` — file: ${u.videoRef}` : ''}
            {u.videoSize !== null ? ` — ${u.videoSize} bytes` : ''}
            {' — stored on server: no (reference only)'}
            <ul>
              {(u.targets ?? []).map((t) => (
                <li key={t.id}>
                  {t.platform} — {t.status}
                  {t.platformUrl ? (
                    <>
                      {' — '}
                      <a href={t.platformUrl} target="_blank" rel="noreferrer">{t.platformUrl}</a>
                    </>
                  ) : null}
                  {t.error ? ` — ${t.error}` : ''}
                  {t.privacyStatus ? ` — privacy: ${t.privacyStatus}` : ''}
                </li>
              ))}
            </ul>
            {' '}
            {confirmUploadId === u.id ? (
              <>
                <button type="button" onClick={() => void uploadVideo(u.id)} disabled={uploadingId === u.id}>
                  {uploadingId === u.id ? 'Uploading…' : 'Yes, upload to real platforms now'}
                </button>
                {' '}
                <button type="button" onClick={() => setConfirmUploadId(null)}>Cancel</button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirmUploadId(u.id)}>Upload to platforms</button>
            )}
            {' '}
            <button type="button" onClick={() => void removeUpload(u.id)}>Delete</button>
          </li>
        ))}
      </ul>
      {lastUploadResults ? (
        <div>
          <h3>Last upload results</h3>
          <ul>
            {lastUploadResults.map((r) => (
              <li key={r.platform}>
                {r.platform} — {r.status}
                {r.url ? (
                  <>
                    {' — '}
                    <a href={r.url} target="_blank" rel="noreferrer">{r.url}</a>
                  </>
                ) : null}
                {r.error ? ` — ${r.error}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p>Signed in as {email}.</p>
    </section>
  );
}

export default SocialPanel;
