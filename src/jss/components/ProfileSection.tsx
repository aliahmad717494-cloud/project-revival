// @ts-nocheck
/**
 * Your profile — client panel (§AI Stream 2, 20 Nov 2026; Stage C2
 * profile/username extension, 25 Nov 2026; MASTER UPGRADE community
 * extension, 26 Nov 2026).
 *
 * A social-media-style profile page (cover, photo, display name,
 * username, bio, account details, creation date) plus — since the
 * MASTER UPGRADE — the user's own public community posts below it.
 * The existing country + mobile editing is kept exactly as it was
 * (PUT /api/v1/me/profile), extended with:
 * display name, username claim/change (with availability check),
 * photo/cover upload (server-local storage, JPEG/PNG/WebP only),
 * and a visibility toggle (private by default, opt-in public).
 *
 * The blue "Verified by JSS" badge is shown here when the server
 * says this profile is verified. It is an admin-granted JSS mark,
 * not an external identity check. There is NO verification-request
 * flow — badges are granted by an admin only.
 *
 * Privacy: the client's email and mobile are account information —
 * they are shown here only to the signed-in owner, never to anyone
 * else, and never appear in a public profile or search result (the
 * server enforces that with an allow-list; this UI hides nothing
 * by itself). A private profile's photo is never served publicly.
 *
 * Talks to the REAL profile routes through UserApi (setLocation /
 * setMobile / getMyProfile / updateMyProfile / checkUsername /
 * uploadProfilePhoto). A failed save shows the server's message —
 * never a silent success.
 */
import { useCallback, useEffect, useState } from 'react';
import { UserApi, UserApiError, type UserProfile, type UserProfileDetails } from '../modules/ai/settings-api';
import { createCommunityApi, FOLLOW_CHANGED_EVENT } from '../modules/community/community-api';
import { getUserCsrfToken } from '../modules/ai/settings-api';
import { COUNTRIES, countryNameForCode } from '../modules/ai/countries';
import { validateUsername, validateDisplayName } from '../modules/profiles/username-rules';
import { VerifiedBadge } from './VerifiedBadge';
import { CommunityFeed } from './CommunityFeed';

interface Props {
  user: UserProfile;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** Called with the updated profile after a successful save. */
  onProfileChange?: (user: UserProfile) => void;
}

const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
const COVER_MAX_BYTES = 4 * 1024 * 1024;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

export default function ProfileSection({ user, fetchFn, baseUrl, onProfileChange }: Props) {
  const [locationCountry, setLocationCountry] = useState(user.locationCountry ?? '');
  const [mobile, setMobile] = useState(user.mobile ?? '');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingLocation, setSavingLocation] = useState(false);
  const [savingMobile, setSavingMobile] = useState(false);

  // Stage C2 — user-owned profile fields.
  const [profile, setProfile] = useState<UserProfileDetails | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [savingProfile, setSavingProfile] = useState(false);
  const [checkingUsername, setCheckingUsername] = useState(false);
  const [usernameVerdict, setUsernameVerdict] = useState<string | null>(null);
  const [uploadingKind, setUploadingKind] = useState<'photo' | 'cover' | null>(null);

  // SOCIAL AUDIT (v47) — own follower / following counts, read from
  // the server (never derived from the profile form). Null = not
  // loaded yet / unavailable; the row is hidden rather than guessed.
  const [followCounts, setFollowCounts] = useState<{ followerCount: number; followingCount: number } | null>(null);
  const loadFollowCounts = useCallback(async () => {
    try {
      const api = createCommunityApi({ baseUrl, fetchFn, csrfToken: getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
      const [followers, following] = await Promise.all([api.listMyFollowers(), api.listMyFollowing()]);
      if (followers.ok && following.ok) {
        setFollowCounts({ followerCount: followers.total, followingCount: following.total });
      }
    } catch {
      // Counts stay hidden — never a guessed 0.
    }
  }, [baseUrl, fetchFn]);
  useEffect(() => {
    let cancelled = false;
    void (async () => { if (!cancelled) await loadFollowCounts(); })();
    // A follow/unfollow anywhere on the page refreshes these counts
    // without a reload (see FOLLOW_CHANGED_EVENT).
    const onFollowChanged = () => { void loadFollowCounts(); };
    window.addEventListener(FOLLOW_CHANGED_EVENT, onFollowChanged);
    return () => { cancelled = true; window.removeEventListener(FOLLOW_CHANGED_EVENT, onFollowChanged); };
  }, [loadFollowCounts]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const api = new UserApi({ baseUrl, fetchFn });
        const result = await api.getMyProfile();
        if (cancelled) return;
        const p = result.profile;
        setProfile(p);
        if (p) {
          setDisplayName(p.displayName ?? '');
          setUsername(p.username ?? '');
          setBio(p.bio ?? '');
          setVisibility(p.visibility ?? 'private');
        }
      } catch {
        // Profile fields stay editable from empty state; country +
        // mobile below keep working. The error surfaces on save.
        if (!cancelled) setProfile(null);
      } finally {
        if (!cancelled) setProfileLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [baseUrl, fetchFn]);

  const saveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!locationCountry) {
      setError('Please choose a country.');
      return;
    }
    setSavingLocation(true);
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const result = await api.setLocation(locationCountry);
      onProfileChange?.(result.user);
      setNotice(result.note ?? 'Country saved.');
    } catch (err) {
      setError(err instanceof UserApiError ? err.message : 'Could not save your country — try again.');
    } finally {
      setSavingLocation(false);
    }
  };

  const saveMobile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingMobile(true);
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const result = await api.setMobile(mobile.trim() ? mobile.trim() : null);
      onProfileChange?.(result.user);
      setNotice(result.note ?? 'Mobile number saved.');
    } catch (err) {
      setError(err instanceof UserApiError ? err.message : 'Could not save your mobile number — try again.');
    } finally {
      setSavingMobile(false);
    }
  };

  const checkUsernameAvailability = async () => {
    const v = validateUsername(username);
    if (username.trim() && !v.ok) {
      setUsernameVerdict(v.message);
      return;
    }
    if (!username.trim()) {
      setUsernameVerdict('Choose a username first.');
      return;
    }
    if (username.trim().toLowerCase() === (profile?.username ?? '')) {
      setUsernameVerdict('This is your current username.');
      return;
    }
    setCheckingUsername(true);
    setUsernameVerdict(null);
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const result = await api.checkUsername(username.trim());
      setUsernameVerdict(result.available ? `@${result.username ?? username.trim().toLowerCase()} is available.` : (result.message ?? 'That username is not available.'));
    } catch (err) {
      setUsernameVerdict(err instanceof UserApiError ? err.message : 'Could not check that username — try again.');
    } finally {
      setCheckingUsername(false);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (displayName.trim()) {
      const v = validateDisplayName(displayName);
      if (!v.ok) { setError(v.message); return; }
    }
    if (username.trim()) {
      const v = validateUsername(username);
      if (!v.ok) { setError(v.message); return; }
    }
    setSavingProfile(true);
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const result = await api.updateMyProfile({
        display_name: displayName.trim() ? displayName.trim() : null,
        username: username.trim() ? username.trim() : null,
        bio: bio.trim() ? bio.trim() : null,
        visibility,
      });
      setProfile(result.profile);
      if (result.profile) {
        setDisplayName(result.profile.displayName ?? '');
        setUsername(result.profile.username ?? '');
        setBio(result.profile.bio ?? '');
        setVisibility(result.profile.visibility ?? 'private');
      }
      setNotice(result.note ?? 'Profile saved.');
    } catch (err) {
      setError(err instanceof UserApiError ? err.message : 'Could not save your profile — try again.');
    } finally {
      setSavingProfile(false);
    }
  };

  const uploadImage = async (kind: 'photo' | 'cover', file: File | undefined) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    const maxBytes = kind === 'cover' ? COVER_MAX_BYTES : PHOTO_MAX_BYTES;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Only JPEG, PNG and WebP images are accepted.');
      return;
    }
    if (file.size > maxBytes) {
      setError(`${kind === 'cover' ? 'Cover' : 'Photo'} must be ${Math.round(maxBytes / 1024 / 1024)} MB or smaller.`);
      return;
    }
    setUploadingKind(kind);
    try {
      const base64 = await fileToBase64(file);
      const api = new UserApi({ baseUrl, fetchFn });
      const result = await api.uploadProfilePhoto(kind, base64);
      setProfile(result.profile);
      setNotice(result.note ?? 'Photo saved.');
    } catch (err) {
      setError(err instanceof UserApiError ? err.message : 'Could not upload that image — try again.');
    } finally {
      setUploadingKind(null);
    }
  };

  const memberSince = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString()
    : null;
  const initials = (displayName.trim() || user.name || user.email || '?').trim().slice(0, 1).toUpperCase();

  return (
    <section aria-label="Your profile" data-testid="profile-section" className="panel">
      <h2>Your profile</h2>
      {profile?.coverUrl ? (
        <img src={profile.coverUrl} alt="" data-testid="profile-cover" style={{ width: '100%', maxHeight: 160, objectFit: 'cover', borderRadius: 12 }} />
      ) : null}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 12 }}>
        {profile?.photoUrl ? (
          <img src={profile.photoUrl} alt="Your profile photo" data-testid="profile-photo" style={{ width: 72, height: 72, borderRadius: '50%', objectFit: 'cover' }} />
        ) : (
          <span aria-hidden="true" style={{ width: 72, height: 72, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, fontWeight: 700, background: '#e8e8e8' }}>{initials}</span>
        )}
        <div>
          <p style={{ margin: 0 }}>
            <strong>{displayName.trim() || user.name || 'No display name yet'}</strong>
            {profile?.verified ? <>{' '}<VerifiedBadge /></> : null}
            {username.trim() ? ` · @${username.trim().toLowerCase()}` : ''}
          </p>
          <p style={{ margin: 0 }}>
            Signed in as <strong>{user.email}</strong> · {user.role}
            {user.locationCountry ? ` · ${countryNameForCode(user.locationCountry) ?? user.locationCountry}` : ' · Country not set'}
          </p>
          <p style={{ margin: 0 }}>
            {memberSince ? `Member since ${memberSince}` : 'Member since —'}
            {profile?.usernameChangedAt ? ` · Username last changed ${new Date(profile.usernameChangedAt).toLocaleDateString()}` : ''}
            {` · Profile ${visibility === 'public' ? 'public' : 'private'}`}
          </p>
        </div>
      </div>
      {bio.trim() ? <p>{bio.trim()}</p> : null}
      {followCounts !== null ? (
        <p data-testid="profile-follow-counts">
          {followCounts.followerCount} follower{followCounts.followerCount === 1 ? '' : 's'} · {followCounts.followingCount} following
        </p>
      ) : null}
      <p className="privacy-note">
        Your email and mobile number are private account information — they are shown only to you here
        and never appear in a public profile or search result.
      </p>

      <form onSubmit={saveProfile}>
        <label>
          Display name
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="How should others see your name?"
            maxLength={50}
            aria-label="Display name"
          />
        </label>
        <label>
          Username
          <input
            type="text"
            value={username}
            onChange={(e) => { setUsername(e.target.value); setUsernameVerdict(null); }}
            placeholder="e.g. alice.wonder"
            maxLength={30}
            autoComplete="username"
            aria-label="Username"
          />
        </label>
        <p className="privacy-note">3–30 characters: lowercase letters, numbers, dots, underscores and hyphens. You can change it once every 30 days; a released username is held for 90 days.</p>
        <div>
          <button type="button" className="btn small-btn" onClick={() => void checkUsernameAvailability()} disabled={checkingUsername || !username.trim()}>
            {checkingUsername ? 'Checking…' : 'Check availability'}
          </button>
          {usernameVerdict ? <span role="status"> {usernameVerdict}</span> : null}
        </div>
        <label>
          Bio
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="A short line about you (optional)"
            maxLength={500}
            rows={3}
            aria-label="Bio"
          />
        </label>
        <fieldset>
          <legend>Profile visibility</legend>
          <label>
            <input type="radio" name="profile-visibility" value="private" checked={visibility === 'private'} onChange={() => setVisibility('private')} />
            {' '}Private — only you can see your profile
          </label>
          <label>
            <input type="radio" name="profile-visibility" value="public" checked={visibility === 'public'} onChange={() => setVisibility('public')} />
            {' '}Public — your username, display name and photo can appear in client search
          </label>
        </fieldset>
        <button type="submit" className="btn small-btn" disabled={savingProfile || !profileLoaded}>
          {savingProfile ? 'Saving…' : 'Save profile'}
        </button>
      </form>

      <div>
        <label>
          Profile photo (JPEG, PNG or WebP, up to 2 MB)
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Profile photo"
            onChange={(e) => void uploadImage('photo', e.target.files?.[0])}
            disabled={uploadingKind !== null}
          />
        </label>
        <label>
          Cover photo (JPEG, PNG or WebP, up to 4 MB)
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Cover photo"
            onChange={(e) => void uploadImage('cover', e.target.files?.[0])}
            disabled={uploadingKind !== null}
          />
        </label>
        {uploadingKind ? <p role="status">Uploading {uploadingKind}…</p> : null}
        <p className="privacy-note">Photos are stored on the JSS server and shown only on a public profile. A private profile&apos;s photos are never served.</p>
      </div>

      <form onSubmit={saveLocation}>
        <label>
          Your country
          <select
            value={locationCountry}
            onChange={(e) => setLocationCountry(e.target.value)}
            aria-label="Your country"
            required
          >
            <option value="">Choose your country</option>
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>{c.name}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn small-btn" disabled={savingLocation}>
          {savingLocation ? 'Saving…' : 'Save country'}
        </button>
      </form>
      <form onSubmit={saveMobile}>
        <label>
          Mobile number (for mobile sign-in)
          <input
            type="tel"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            autoComplete="tel"
            placeholder="+92 300 1234567"
          />
        </label>
        <button type="submit" className="btn small-btn" disabled={savingMobile}>
          {savingMobile ? 'Saving…' : 'Save mobile number'}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {notice && <p className="auth-notice">{notice}</p>}

      {/* MASTER UPGRADE (26 Nov 2026) — the user's own public posts.
          Shown only once a username exists; the feed filters to this
          author client-side over the newest posts loaded. No
          verification-request flow lives here — badges are admin-grant
          only. */}
      {username.trim() ? (
        <CommunityFeed
          authorUsername={username.trim().toLowerCase()}
          heading="Your public posts"
          showComposer={false}
          currentUsername={username.trim().toLowerCase()}
          fetchFn={fetchFn}
          baseUrl={baseUrl}
        />
      ) : (
        <p className="privacy-note">Claim a username above to see your public posts here.</p>
      )}
    </section>
  );
}
