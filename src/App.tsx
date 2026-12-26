/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {onAuthStateChanged, signOut} from 'firebase/auth';
import {useCallback, useEffect, useRef, useState} from 'react';
import {AdminPage} from './components/AdminPage.tsx';
import {CapturePage, type CapturedShot} from './components/CapturePage.tsx';
import {DeviceGalleryModal} from './components/DeviceGalleryModal.tsx';
import {EditPhotosPage} from './components/EditPhotosPage.tsx';
import {LayoutSelectPage} from './components/LayoutSelectPage.tsx';
import {OfflineIndicator} from './components/OfflineIndicator.tsx';
import {OutputPage} from './components/OutputPage.tsx';
import {SelectPhotosPage} from './components/SelectPhotosPage.tsx';
import {SessionDownloadPage} from './components/SessionDownloadPage.tsx';
import {ThemeBackdrop} from './components/ThemeBackdrop.tsx';
import {UserEntryGate} from './components/UserEntryGate.tsx';
import {WelcomePage} from './components/WelcomePage.tsx';
import {
  createBoothSession,
  fetchBoothSession,
  fetchBoothSettings,
  finalizeBoothSession,
  uploadSessionMedia,
  type ApiError,
} from './lib/api.ts';
import {
  clearDevicePreset,
  clearEmailEntry,
  clearGuestEntry,
  getOrCreateDeviceId,
  loadDevicePreset,
  loadEmailEntry,
  loadGuestEntry,
  saveDevicePreset,
  saveEmailEntry,
  saveGuestEntry,
  type DevicePreset,
} from './lib/deviceIdentity.ts';
import {auth, testFirestoreConnection} from './lib/firebase.ts';
import {consumeGoogleRedirectResult} from './lib/googleAuth.ts';
import {
  saveSessionMediaCloud,
  saveSessionToFirestore,
  syncPendingLocalSessionsToFirestore,
} from './lib/firebaseSessions.ts';
import {saveLocalMedia} from './lib/localMediaStore.ts';
import {renderFinalStrip} from './lib/stripRenderer.ts';
import {
  renderVideoStrip,
  type RenderedVideoStrip,
} from './lib/videoStripRenderer.ts';
import {
  ADMIN_EMAIL,
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  getFontStack,
  getLayoutById,
  resolveThemeStyle,
  type BoothSession,
  type BoothSettings,
  type BoothTheme,
  type BorderColorId,
  type FaceFilterId,
  type FilterId,
  type FontSizeScale,
  type LayoutId,
  type ThemeFontDisplay,
} from './shared/types.ts';

type BoothStep = 'welcome' | 'layout' | 'capture' | 'select' | 'edit' | 'output';
type SessionReturnTarget = 'welcome' | 'admin' | 'gallery';

type AppRoute =
  | {kind: 'booth'}
  | {kind: 'admin'}
  | {kind: 'session'; sessionId: string; deviceId?: string};

function parseRoute(pathname: string, search = ''): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/admin') {
    return {kind: 'admin'};
  }
  const sessionMatch = clean.match(/^\/session\/([a-zA-Z0-9_-]{8,48})$/);
  if (sessionMatch) {
    let deviceId: string | undefined;
    try {
      const params = new URLSearchParams(search);
      const d = params.get('d');
      if (d && /^[a-zA-Z0-9_-]{4,48}$/.test(d)) {
        deviceId = d;
      }
    } catch {
      // Ignore URLSearchParams errors
    }
    return {kind: 'session', sessionId: decodeURIComponent(sessionMatch[1]), deviceId};
  }
  return {kind: 'booth'};
}

export function applyThemeToDocument(theme: BoothTheme, fontOverride?: ThemeFontDisplay): void {
  const root = document.documentElement.style;
  root.setProperty('--theme-canvas', theme.canvas);
  root.setProperty('--theme-surface', theme.surface);
  root.setProperty('--theme-surface-alt', theme.surfaceAlt);
  root.setProperty('--theme-ink', theme.ink);
  root.setProperty('--theme-ink-muted', theme.inkMuted);
  root.setProperty('--theme-hairline', theme.hairline);
  root.setProperty('--theme-accent', theme.accent);
  root.setProperty('--theme-accent-hover', theme.accentHover);
  root.setProperty('--theme-accent-text', theme.accentText);
  root.setProperty('--theme-darkroom', theme.darkroomBg);
  root.setProperty('--theme-font-display', getFontStack(fontOverride || theme.fontDisplay));
  document.documentElement.dataset.themeStyle = resolveThemeStyle(theme);
}

export default function App() {
  const deviceIdRef = useRef<string>(getOrCreateDeviceId());
  const deviceId = deviceIdRef.current;

  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname, window.location.search)
  );
  const [settings, setSettings] = useState<BoothSettings>(DEFAULT_SETTINGS);
  const [devicePreset, setDevicePreset] = useState<DevicePreset | null>(() =>
    loadDevicePreset(deviceId)
  );
  const [authUser, setAuthUser] = useState<{
    uid: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
  } | null>(null);
  const [emailEntry, setEmailEntry] = useState<string>(() => loadEmailEntry());
  const [guestEntered, setGuestEntered] = useState<boolean>(() => Boolean(loadGuestEntry()));
  const [showGallery, setShowGallery] = useState<boolean>(false);
  const [sessionReturnTarget, setSessionReturnTarget] = useState<SessionReturnTarget>('welcome');

  const [step, setStep] = useState<BoothStep>('welcome');
  const [selectedLayout, setSelectedLayout] = useState<LayoutId | null>(null);
  const [shots, setShots] = useState<CapturedShot[]>([]);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [filterId, setFilterId] = useState<FilterId>('original');
  const [faceFilterId, setFaceFilterId] = useState<FaceFilterId>('none');
  const [borderColorId, setBorderColorId] = useState<BorderColorId>(
    DEFAULT_THEME.defaultBorderColor
  );

  // Per-strip customizable text, font & size on the Edit Photos page
  const [stripTitle, setStripTitle] = useState<string>('');
  const [stripFooterText, setStripFooterText] = useState<string>('');
  const [stripFont, setStripFont] = useState<ThemeFontDisplay>('Playfair Display');
  const [stripFontSize, setStripFontSize] = useState<FontSizeScale>('md');
  const [stripBold, setStripBold] = useState<boolean>(false);
  const [stripItalic, setStripItalic] = useState<boolean>(false);
  const [stripUnderline, setStripUnderline] = useState<boolean>(false);

  const [session, setSession] = useState<BoothSession | null>(null);
  const [finalImageDataUrl, setFinalImageDataUrl] = useState<string>('');
  const [finalVideoUrl, setFinalVideoUrl] = useState<string>('');
  const [finalVideoFilename, setFinalVideoFilename] = useState<string>('moving-strip.mp4');
  const [isEncodingVideo, setIsEncodingVideo] = useState<boolean>(false);
  const [videoEncodeError, setVideoEncodeError] = useState<string>('');
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string>('');

  const sessionPromiseRef = useRef<Promise<BoothSession> | null>(null);
  const activeShotsRef = useRef<CapturedShot[]>([]);
  const finalVideoUrlRef = useRef<string>('');
  const videoPreRenderRef = useRef<{
    key: string;
    controller: AbortController;
    promise: Promise<RenderedVideoStrip>;
    result: RenderedVideoStrip | null;
  } | null>(null);

  // Booth Name is strictly Admin-controlled (header only — never on photostrip)
  const effectiveBrandName = settings.brandName || "Sammy's";
  // Event Title & Footer appear on the photo strip and can be edited per device or in Admin
  const effectiveEventTitle =
    devicePreset?.eventTitle?.trim() || settings.eventTitle || 'Event Photo Booth';
  const effectiveFooterText =
    devicePreset?.footerText !== undefined
      ? devicePreset.footerText
      : settings.layoutFooterText || '';
  const effectiveTheme = devicePreset?.theme || settings.theme || DEFAULT_THEME;
  const effectiveFontDisplay: ThemeFontDisplay =
    devicePreset?.fontDisplay || effectiveTheme.fontDisplay || 'Playfair Display';
  const effectiveFontSize: FontSizeScale = devicePreset?.fontSizeScale || 'md';
  const effectiveUserEmail = authUser?.email || emailEntry || '';
  const effectiveIsGuest = !authUser && !emailEntry && guestEntered;

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, '', path);
    const url = new URL(path, window.location.origin);
    setRoute(parseRoute(url.pathname, url.search));
    window.scrollTo({top: 0, behavior: 'instant'});
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute(window.location.pathname, window.location.search));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      if (u) {
        setAuthUser({
          uid: u.uid,
          email: u.email || '',
          displayName: u.displayName || u.email || 'User',
          emailVerified: Boolean(u.emailVerified),
        });
      } else {
        setAuthUser(null);
      }
    });
    void consumeGoogleRedirectResult().then((u) => {
      if (!u) return;
      clearGuestEntry();
      setGuestEntered(false);
      const email = u.email || '';
      if (u.emailVerified && email.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        navigate('/admin');
      }
    });
    return () => unsub();
  }, [navigate]);

  const isAdminButtonVisible =
    effectiveUserEmail.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();

  useEffect(() => {
    applyThemeToDocument(effectiveTheme, effectiveFontDisplay);
  }, [effectiveTheme, effectiveFontDisplay]);

  useEffect(() => {
    document.title = `${effectiveBrandName} — Event Photo Booth`;
  }, [effectiveBrandName]);

  const refreshSettings = useCallback(async () => {
    try {
      const latest = await fetchBoothSettings();
      setSettings(latest);
    } catch {
      // Keep default/previous settings when offline
    }
  }, []);

  useEffect(() => {
    void refreshSettings();
    void testFirestoreConnection();
    void syncPendingLocalSessionsToFirestore(deviceId);

    const handleOnline = () => {
      void refreshSettings();
      void syncPendingLocalSessionsToFirestore(deviceId);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [refreshSettings, deviceId]);

  const handleSaveDevicePreset = useCallback(
    (patch: {
      eventTitle?: string;
      footerText?: string;
      theme?: BoothTheme;
      fontDisplay?: ThemeFontDisplay;
      fontSizeScale?: FontSizeScale;
    }) => {
      const saved = saveDevicePreset(patch, deviceId);
      setDevicePreset(saved);
    },
    [deviceId]
  );

  const handleResetDevicePreset = useCallback(() => {
    clearDevicePreset(deviceId);
    setDevicePreset(null);
  }, [deviceId]);

  const handleSwitchAccount = useCallback(() => {
    clearGuestEntry();
    clearEmailEntry();
    setGuestEntered(false);
    setEmailEntry('');
    if (auth.currentUser) {
      void signOut(auth);
    }
  }, []);

  const cleanupShots = useCallback(() => {
    for (const s of activeShotsRef.current) {
      URL.revokeObjectURL(s.photoUrl);
    }
    activeShotsRef.current = [];
  }, []);

  const cancelVideoPreRender = useCallback(() => {
    if (videoPreRenderRef.current) {
      videoPreRenderRef.current.controller.abort();
      videoPreRenderRef.current = null;
    }
  }, []);

  const seedStripDefaults = useCallback(() => {
    setStripTitle(effectiveEventTitle);
    setStripFooterText(effectiveFooterText);
    setStripFont(effectiveFontDisplay);
    setStripFontSize(effectiveFontSize);
  }, [effectiveEventTitle, effectiveFooterText, effectiveFontDisplay, effectiveFontSize]);

  const resetToWelcome = useCallback(() => {
    cancelVideoPreRender();
    cleanupShots();
    if (finalVideoUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(finalVideoUrlRef.current);
    }
    finalVideoUrlRef.current = '';
    setShots([]);
    setSelectedIndices([]);
    setSelectedLayout(null);
    setFilterId('original');
    setFaceFilterId('none');
    setBorderColorId(effectiveTheme.defaultBorderColor || 'white');
    setStripBold(false);
    setStripItalic(false);
    setStripUnderline(false);
    setSession(null);
    sessionPromiseRef.current = null;
    setFinalImageDataUrl('');
    setFinalVideoUrl('');
    setFinalVideoFilename('moving-strip.mp4');
    setIsEncodingVideo(false);
    setVideoEncodeError('');
    setExportError('');
    setStep('welcome');
    void refreshSettings();
  }, [cancelVideoPreRender, cleanupShots, refreshSettings, effectiveTheme.defaultBorderColor]);

  const buildVideoCacheKey = useCallback(
    (
      layoutId: LayoutId,
      fId: FilterId,
      ffId: FaceFilterId,
      bId: BorderColorId,
      indices: number[],
      title: string,
      footer: string,
      font: ThemeFontDisplay,
      fontSize: FontSizeScale,
      bold: boolean,
      italic: boolean,
      underline: boolean
    ) =>
      [
        layoutId,
        fId,
        ffId,
        bId,
        indices.join(','),
        title.trim(),
        footer.trim(),
        font,
        fontSize,
        bold ? 'b1' : 'b0',
        italic ? 'i1' : 'i0',
        underline ? 'u1' : 'u0',
      ].join('|'),
    []
  );

  const startVideoRenderFor = useCallback(
    (
      layoutId: LayoutId,
      fId: FilterId,
      ffId: FaceFilterId,
      bId: BorderColorId,
      indices: number[],
      title: string,
      footer: string,
      font: ThemeFontDisplay,
      fontSize: FontSizeScale,
      bold: boolean,
      italic: boolean,
      underline: boolean
    ) => {
      const key = buildVideoCacheKey(
        layoutId,
        fId,
        ffId,
        bId,
        indices,
        title,
        footer,
        font,
        fontSize,
        bold,
        italic,
        underline
      );
      const existing = videoPreRenderRef.current;
      if (existing && existing.key === key && !existing.controller.signal.aborted) {
        return existing;
      }
      cancelVideoPreRender();

      const controller = new AbortController();
      const chosenSlots = indices.map((idx) => {
        const shot = shots.find((s) => s.index === idx);
        return {
          photoUrl: shot?.photoUrl,
          videoBlob: shot?.videoBlob || null,
          durationMs: shot?.videoDurationMs,
        };
      });

      const entry: {
        key: string;
        controller: AbortController;
        promise: Promise<RenderedVideoStrip>;
        result: RenderedVideoStrip | null;
      } = {
        key,
        controller,
        result: null,
        promise: renderVideoStrip({
          layoutId,
          filterId: fId,
          faceFilterId: ffId,
          borderColorId: bId,
          slots: chosenSlots,
          eventTitle: title,
          footerText: footer,
          fontDisplay: font,
          fontSizeScale: fontSize,
          fontBold: bold,
          fontItalic: italic,
          fontUnderline: underline,
          signal: controller.signal,
        }),
      };

      entry.promise = entry.promise.then((rendered) => {
        if (!controller.signal.aborted) {
          entry.result = rendered;
        }
        return rendered;
      });
      entry.promise.catch(() => {});
      videoPreRenderRef.current = entry;
      return entry;
    },
    [buildVideoCacheKey, cancelVideoPreRender, shots]
  );

  // Pre-render the moving video strip silently while guest previews edits
  useEffect(() => {
    if (step !== 'edit' || selectedIndices.length === 0) return;
    const layoutId = selectedLayout || settings.enabledLayouts[0] || 'strip-4';
    const resolvedTitle = stripTitle.trim() || effectiveEventTitle;
    const timer = window.setTimeout(() => {
      startVideoRenderFor(
        layoutId,
        filterId,
        faceFilterId,
        borderColorId,
        selectedIndices,
        resolvedTitle,
        stripFooterText,
        stripFont,
        stripFontSize,
        stripBold,
        stripItalic,
        stripUnderline
      );
    }, 320);
    return () => window.clearTimeout(timer);
  }, [
    step,
    selectedLayout,
    settings.enabledLayouts,
    filterId,
    faceFilterId,
    borderColorId,
    selectedIndices,
    stripTitle,
    stripFooterText,
    stripFont,
    stripFontSize,
    stripBold,
    stripItalic,
    stripUnderline,
    effectiveEventTitle,
    startVideoRenderFor,
  ]);

  const attachRenderedVideo = useCallback(
    (targetSessionId: string, rendered: RenderedVideoStrip) => {
      const localUrl = URL.createObjectURL(rendered.blob);
      if (finalVideoUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(finalVideoUrlRef.current);
      }
      finalVideoUrlRef.current = localUrl;
      const filename = `final-video.${rendered.extension}`;
      setFinalVideoUrl(localUrl);
      setFinalVideoFilename(filename);
      setVideoEncodeError('');
      setIsEncodingVideo(false);

      setSession((prev) => {
        if (!prev || prev.id !== targetSessionId) return prev;
        return {
          ...prev,
          finalVideo: {
            filename,
            mimeType: rendered.mimeType,
            size: rendered.blob.size,
            durationMs: rendered.durationMs,
            url: prev.finalVideo?.url || localUrl,
            downloadUrl: prev.finalVideo?.downloadUrl || localUrl,
          },
        };
      });

      void (async () => {
        // Persist locally FIRST so even offline sessions or quick tab closes keep the video recoverable
        await saveLocalMedia({
          sessionId: targetSessionId,
          deviceId,
          kind: 'final-video',
          filename,
          blob: rendered.blob,
          durationMs: rendered.durationMs,
        });

        const [uploadRes, cloudRes] = await Promise.all([
          uploadSessionMedia({
            sessionId: targetSessionId,
            deviceId,
            kind: 'final-video',
            blob: rendered.blob,
            filename,
            durationMs: rendered.durationMs,
          }).catch(() => null),
          saveSessionMediaCloud({
            sessionId: targetSessionId,
            deviceId,
            kind: 'final-video',
            filename,
            blob: rendered.blob,
            durationMs: rendered.durationMs,
          }).catch((err) => {
            console.warn('Could not save moving strip video to cloud storage:', err);
            return {ok: false, storage: 'none' as const, url: undefined, downloadUrl: undefined};
          }),
        ]);

        if (!cloudRes.ok) {
          console.warn(
            `Moving strip video (${Math.round(rendered.blob.size / 1024)} KB) kept locally in IndexedDB and will retry syncing when possible.`
          );
        }

        const resolvedUrl = cloudRes.url || uploadRes?.url || localUrl;
        const resolvedDownloadUrl = cloudRes.downloadUrl || uploadRes?.downloadUrl || resolvedUrl;
        setSession((prev) => {
          if (!prev || prev.id !== targetSessionId) return prev;
          return {
            ...prev,
            finalVideo: {
              filename,
              mimeType: rendered.mimeType,
              size: rendered.blob.size,
              durationMs: rendered.durationMs,
              url: resolvedUrl,
              downloadUrl: resolvedDownloadUrl,
            },
          };
        });
      })();
    },
    [deviceId]
  );

  const uploadShotAssets = useCallback(
    async (sessionId: string, captured: CapturedShot[]) => {
      for (const shot of captured) {
        try {
          await uploadSessionMedia({
            sessionId,
            deviceId,
            kind: 'photo',
            index: shot.index,
            blob: shot.photoBlob,
            filename: `photo-${shot.index}.jpg`,
          });
        } catch {
          // Continue uploading remaining items
        }
      }

      for (const shot of captured) {
        if (!shot.videoBlob) continue;
        const ext = shot.videoMimeType.includes('mp4') ? 'mp4' : 'webm';
        try {
          await uploadSessionMedia({
            sessionId,
            deviceId,
            kind: 'video',
            index: shot.index,
            blob: shot.videoBlob,
            filename: `video-${shot.index}.${ext}`,
            durationMs: shot.videoDurationMs,
          });
        } catch {
          // Continue uploading remaining items
        }
      }

      try {
        const refreshed = await fetchBoothSession(sessionId, deviceId);
        setSession((prev) => {
          if (!prev || prev.id !== refreshed.id) return prev;
          return {
            ...refreshed,
            qrDataUrl: refreshed.qrDataUrl || prev.qrDataUrl,
            shareUrl: refreshed.shareUrl || prev.shareUrl,
            finalPhoto: refreshed.finalPhoto?.url ? refreshed.finalPhoto : prev.finalPhoto,
            finalVideo: refreshed.finalVideo?.url ? refreshed.finalVideo : prev.finalVideo,
          };
        });
      } catch {
        // Keep existing session state
      }
    },
    [deviceId]
  );

  const startBackgroundUploads = useCallback(
    (layoutId: LayoutId, captured: CapturedShot[]) => {
      const promise = createBoothSession(layoutId, {
        deviceId,
        eventTitle: effectiveEventTitle,
        layoutFooterText: effectiveFooterText,
        isGuest: effectiveIsGuest,
        ownerUid: authUser?.uid || '',
        ownerEmail: effectiveUserEmail,
      }).then((created) => {
        setSession(created);
        return created;
      });
      sessionPromiseRef.current = promise;

      void (async () => {
        let created: BoothSession;
        try {
          created = await promise;
        } catch {
          return;
        }
        await uploadShotAssets(created.id, captured);
      })();
    },
    [authUser, deviceId, effectiveEventTitle, effectiveFooterText, effectiveIsGuest, effectiveUserEmail, uploadShotAssets]
  );

  const handleCaptureComplete = useCallback(
    (captured: CapturedShot[]) => {
      cleanupShots();
      activeShotsRef.current = captured;
      setShots(captured);
      setSelectedIndices([]);
      setBorderColorId(effectiveTheme.defaultBorderColor || 'white');
      seedStripDefaults();
      setStep('select');
      const activeLayout = selectedLayout || settings.enabledLayouts[0] || 'strip-4';
      startBackgroundUploads(activeLayout, captured);
    },
    [cleanupShots, effectiveTheme.defaultBorderColor, seedStripDefaults, selectedLayout, settings.enabledLayouts, startBackgroundUploads]
  );

  const handleToggleShot = useCallback(
    (shotIndex: number) => {
      const layoutId = selectedLayout || settings.enabledLayouts[0] || 'strip-4';
      const layout = getLayoutById(layoutId);
      setSelectedIndices((prev) => {
        if (prev.includes(shotIndex)) {
          return prev.filter((id) => id !== shotIndex);
        }
        if (prev.length >= layout.photoCount) {
          return [...prev.slice(0, layout.photoCount - 1), shotIndex];
        }
        return [...prev, shotIndex];
      });
    },
    [selectedLayout, settings.enabledLayouts]
  );

  const handleRemoveSlot = useCallback((slotIndex: number) => {
    setSelectedIndices((prev) => prev.filter((_, idx) => idx !== slotIndex));
  }, []);

  const handleFinishAndSave = useCallback(async () => {
    const layoutId = selectedLayout || settings.enabledLayouts[0] || 'strip-4';
    const resolvedTitle = stripTitle.trim() || effectiveEventTitle;
    setIsExporting(true);
    setExportError('');

    try {
      const videoEntry = startVideoRenderFor(
        layoutId,
        filterId,
        faceFilterId,
        borderColorId,
        selectedIndices,
        resolvedTitle,
        stripFooterText,
        stripFont,
        stripFontSize,
        stripBold,
        stripItalic,
        stripUnderline
      );

      const imageSources = selectedIndices
        .map((idx) => shots.find((s) => s.index === idx)?.photoUrl)
        .filter((url): url is string => Boolean(url));

      const {blob, dataUrl} = await renderFinalStrip({
        layoutId,
        filterId,
        faceFilterId,
        borderColorId,
        imageSources,
        eventTitle: resolvedTitle,
        footerText: stripFooterText,
        fontDisplay: stripFont,
        fontSizeScale: stripFontSize,
        fontBold: stripBold,
        fontItalic: stripItalic,
        fontUnderline: stripUnderline,
      });

      setFinalImageDataUrl(dataUrl);

      const finalizeWithSession = async (targetSession: BoothSession): Promise<BoothSession> => {
        await uploadSessionMedia({
          sessionId: targetSession.id,
          deviceId,
          kind: 'final',
          blob,
          filename: 'final.png',
        });

        return finalizeBoothSession({
          sessionId: targetSession.id,
          deviceId,
          layoutId,
          filterId,
          faceFilterId,
          borderColorId,
          stripFont,
          stripFontSize,
          stripBold,
          stripItalic,
          stripUnderline,
          selectedIndices,
          eventTitle: resolvedTitle,
          layoutFooterText: stripFooterText,
          isGuest: effectiveIsGuest,
          ownerUid: authUser?.uid || '',
          ownerEmail: effectiveUserEmail,
        });
      };

      let currentSession: BoothSession;
      if (sessionPromiseRef.current) {
        try {
          currentSession = await sessionPromiseRef.current;
        } catch {
          currentSession = await createBoothSession(layoutId, {
            deviceId,
            eventTitle: resolvedTitle,
            layoutFooterText: stripFooterText,
            isGuest: effectiveIsGuest,
            ownerUid: authUser?.uid || '',
            ownerEmail: effectiveUserEmail,
          });
          sessionPromiseRef.current = Promise.resolve(currentSession);
        }
      } else {
        currentSession = await createBoothSession(layoutId, {
          deviceId,
          eventTitle: resolvedTitle,
          layoutFooterText: stripFooterText,
          isGuest: effectiveIsGuest,
          ownerUid: authUser?.uid || '',
          ownerEmail: effectiveUserEmail,
        });
        sessionPromiseRef.current = Promise.resolve(currentSession);
      }

      let finalized: BoothSession;
      try {
        finalized = await finalizeWithSession(currentSession);
      } catch (err) {
        const apiErr = err as ApiError;
        const isNotFound =
          apiErr?.status === 404 ||
          (err instanceof Error && /404|not found/i.test(err.message));
        if (!isNotFound) throw err;

        const freshSession = await createBoothSession(layoutId, {
          deviceId,
          eventTitle: resolvedTitle,
          layoutFooterText: stripFooterText,
          isGuest: effectiveIsGuest,
          ownerUid: authUser?.uid || '',
          ownerEmail: effectiveUserEmail,
        });
        sessionPromiseRef.current = Promise.resolve(freshSession);
        setSession(freshSession);
        if (shots.length > 0) void uploadShotAssets(freshSession.id, shots);
        finalized = await finalizeWithSession(freshSession);
      }

      setSession(finalized);
      if (finalVideoUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(finalVideoUrlRef.current);
      }
      finalVideoUrlRef.current = '';
      setFinalVideoUrl('');
      setVideoEncodeError('');

      if (videoEntry.result) {
        attachRenderedVideo(finalized.id, videoEntry.result);
      } else {
        setIsEncodingVideo(true);
        void videoEntry.promise
          .then((rendered) => {
            attachRenderedVideo(finalized.id, rendered);
          })
          .catch((err) => {
            if (err instanceof Error && err.name === 'AbortError') return;
            setVideoEncodeError(
              err instanceof Error ? err.message : 'Could not create moving video strip.'
            );
            setIsEncodingVideo(false);
          });
      }

      setStep('output');

      // Persist finalized session record & preview strip inside THIS device's Firestore folder
      void (async () => {
        try {
          await saveSessionToFirestore(finalized, {
            photoCount: selectedIndices.length,
            videoCount: selectedIndices.filter((idx) =>
              Boolean(shots.find((s) => s.index === idx)?.videoBlob)
            ).length,
            isGuest: effectiveIsGuest,
          });
          await saveSessionMediaCloud({
            sessionId: finalized.id,
            deviceId,
            kind: 'final',
            filename: 'final.jpg',
            blob,
          });
        } catch (err) {
          console.warn('Could not save session to Firestore:', err);
        }
      })();
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Could not prepare your final photo strip. Please try again.'
      );
    } finally {
      setIsExporting(false);
    }
  }, [
    attachRenderedVideo,
    authUser,
    borderColorId,
    deviceId,
    effectiveEventTitle,
    effectiveIsGuest,
    effectiveUserEmail,
    faceFilterId,
    filterId,
    selectedIndices,
    selectedLayout,
    settings.enabledLayouts,
    shots,
    startVideoRenderFor,
    stripBold,
    stripFont,
    stripFontSize,
    stripFooterText,
    stripItalic,
    stripTitle,
    stripUnderline,
    uploadShotAssets,
  ]);

  const handleRetryVideoEncode = useCallback(() => {
    if (!session) return;
    const layoutId = selectedLayout || settings.enabledLayouts[0] || 'strip-4';
    const resolvedTitle = stripTitle.trim() || effectiveEventTitle;
    cancelVideoPreRender();
    setVideoEncodeError('');
    setIsEncodingVideo(true);
    const entry = startVideoRenderFor(
      layoutId,
      filterId,
      faceFilterId,
      borderColorId,
      selectedIndices,
      resolvedTitle,
      stripFooterText,
      stripFont,
      stripFontSize,
      stripBold,
      stripItalic,
      stripUnderline
    );
    void entry.promise
      .then((rendered) => attachRenderedVideo(session.id, rendered))
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setVideoEncodeError(
          err instanceof Error ? err.message : 'Could not create moving video strip.'
        );
        setIsEncodingVideo(false);
      });
  }, [
    attachRenderedVideo,
    borderColorId,
    cancelVideoPreRender,
    effectiveEventTitle,
    faceFilterId,
    filterId,
    selectedIndices,
    selectedLayout,
    session,
    settings.enabledLayouts,
    startVideoRenderFor,
    stripBold,
    stripFont,
    stripFontSize,
    stripFooterText,
    stripItalic,
    stripTitle,
    stripUnderline,
  ]);

  const handleOpenSessionFrom = useCallback(
    (origin: SessionReturnTarget, sessionId: string, sessDeviceId?: string) => {
      setSessionReturnTarget(origin);
      setShowGallery(false);
      const query = sessDeviceId && sessDeviceId !== 'legacy' ? `?d=${encodeURIComponent(sessDeviceId)}` : '';
      navigate(`/session/${encodeURIComponent(sessionId)}${query}`);
    },
    [navigate]
  );

  const renderWithBackdrop = (content: React.ReactNode, muted = false) => (
    <>
      <ThemeBackdrop theme={effectiveTheme} muted={muted} />
      <div className="theme-stage">{content}</div>
      <OfflineIndicator />
    </>
  );

  // Admin dashboard (Google Sign-In gated for admin email)
  if (route.kind === 'admin') {
    return renderWithBackdrop(
      <AdminPage
        onSettingsUpdated={(updated) => setSettings(updated)}
        onGoToBooth={() => {
          void refreshSettings();
          navigate('/');
        }}
        onOpenSession={(sessionId, sessDevId) =>
          handleOpenSessionFrom('admin', sessionId, sessDevId)
        }
      />
    );
  }

  // Session download page (kept open for QR scans, with contextual Back button)
  if (route.kind === 'session') {
    const backLabel =
      sessionReturnTarget === 'admin'
        ? 'Back to Admin'
        : sessionReturnTarget === 'gallery'
          ? 'Back to Gallery'
          : 'Back to Booth';

    return renderWithBackdrop(
      <SessionDownloadPage
        sessionId={route.sessionId}
        hintDeviceId={route.deviceId}
        brandName={effectiveBrandName}
        theme={effectiveTheme}
        backLabel={backLabel}
        onBack={() => {
          if (sessionReturnTarget === 'admin') {
            navigate('/admin');
          } else if (sessionReturnTarget === 'gallery') {
            navigate('/');
            setShowGallery(true);
          } else {
            void refreshSettings();
            navigate('/');
          }
        }}
      />
    );
  }

  // Entry gate: Email identifier or Guest Mode (with 7-day auto-delete warning)
  if (!authUser && !emailEntry && !guestEntered) {
    return (
      <>
        <UserEntryGate
          brandName={effectiveBrandName}
          eventTitle={effectiveEventTitle}
          theme={effectiveTheme}
          onEnterAsGuest={() => {
            saveGuestEntry();
            setGuestEntered(true);
          }}
          onEnterWithEmail={(email) => {
            clearGuestEntry();
            setGuestEntered(false);
            const saved = saveEmailEntry(email);
            setEmailEntry(saved);
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  const activeLayout: LayoutId =
    selectedLayout || settings.enabledLayouts[0] || 'strip-4';
  const resolvedStripTitle = stripTitle.trim() || effectiveEventTitle;

  const galleryOverlay = showGallery ? (
    <DeviceGalleryModal
      onClose={() => setShowGallery(false)}
      onOpenSession={(sessionId, sessDevId) =>
        handleOpenSessionFrom('gallery', sessionId, sessDevId)
      }
    />
  ) : null;

  if (step === 'welcome') {
    return renderWithBackdrop(
      <>
        <WelcomePage
          settings={settings}
          brandName={effectiveBrandName}
          eventTitle={effectiveEventTitle}
          footerText={effectiveFooterText}
          theme={effectiveTheme}
          fontDisplay={effectiveFontDisplay}
          fontSizeScale={effectiveFontSize}
          userEmail={effectiveUserEmail}
          isAdmin={isAdminButtonVisible}
          isGuest={effectiveIsGuest}
          onStart={() => {
            void refreshSettings();
            seedStripDefaults();
            setStep('layout');
          }}
          onOpenGallery={() => setShowGallery(true)}
          onOpenAdmin={() => navigate('/admin')}
          onSaveDevicePreset={handleSaveDevicePreset}
          onResetDevicePreset={handleResetDevicePreset}
          onSwitchAccount={handleSwitchAccount}
        />
        {galleryOverlay}
      </>
    );
  }

  if (step === 'layout') {
    return renderWithBackdrop(
      <LayoutSelectPage
        settings={settings}
        stripTitle={effectiveEventTitle}
        stripFont={effectiveFontDisplay}
        stripFontSize={effectiveFontSize}
        selectedLayout={selectedLayout}
        onSelect={setSelectedLayout}
        onBack={() => setStep('welcome')}
        onContinue={() => {
          if (selectedLayout) setStep('capture');
        }}
      />
    );
  }

  if (step === 'capture') {
    return (
      <>
        <CapturePage
          settings={settings}
          layoutId={activeLayout}
          onComplete={handleCaptureComplete}
          onCancel={() => setStep('layout')}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (step === 'select') {
    return renderWithBackdrop(
      <SelectPhotosPage
        settings={settings}
        stripTitle={effectiveEventTitle}
        stripFooterText={effectiveFooterText}
        stripFont={effectiveFontDisplay}
        stripFontSize={effectiveFontSize}
        layoutId={activeLayout}
        shots={shots}
        selectedIndices={selectedIndices}
        onToggleShot={handleToggleShot}
        onRemoveSlot={handleRemoveSlot}
        onClearSelection={() => setSelectedIndices([])}
        onBack={() => setStep('capture')}
        onNext={() => setStep('edit')}
      />
    );
  }

  if (step === 'edit') {
    return renderWithBackdrop(
      <EditPhotosPage
        layoutId={activeLayout}
        shots={shots}
        selectedIndices={selectedIndices}
        filterId={filterId}
        faceFilterId={faceFilterId}
        borderColorId={borderColorId}
        stripTitle={stripTitle}
        stripFooterText={stripFooterText}
        stripFont={stripFont}
        stripFontSize={stripFontSize}
        stripBold={stripBold}
        stripItalic={stripItalic}
        stripUnderline={stripUnderline}
        defaultTitle={effectiveEventTitle}
        defaultFooterText={effectiveFooterText}
        isExporting={isExporting}
        exportError={exportError}
        onSelectFilter={setFilterId}
        onSelectFaceFilter={setFaceFilterId}
        onSelectBorderColor={setBorderColorId}
        onChangeStripTitle={setStripTitle}
        onChangeStripFooterText={setStripFooterText}
        onChangeStripFont={setStripFont}
        onChangeStripFontSize={setStripFontSize}
        onChangeStripBold={setStripBold}
        onChangeStripItalic={setStripItalic}
        onChangeStripUnderline={setStripUnderline}
        onBack={() => setStep('select')}
        onProceed={() => void handleFinishAndSave()}
      />
    );
  }

  return renderWithBackdrop(
    session ? (
      <OutputPage
        session={session}
        brandName={effectiveBrandName}
        theme={effectiveTheme}
        layoutId={activeLayout}
        filterId={filterId}
        faceFilterId={faceFilterId}
        borderColorId={borderColorId}
        eventTitle={resolvedStripTitle}
        footerText={stripFooterText}
        fontDisplay={stripFont}
        fontSizeScale={stripFontSize}
        fontBold={stripBold}
        fontItalic={stripItalic}
        fontUnderline={stripUnderline}
        finalImageDataUrl={finalImageDataUrl}
        finalVideoUrl={finalVideoUrl}
        finalVideoFilename={finalVideoFilename}
        isEncodingVideo={isEncodingVideo}
        videoEncodeError={videoEncodeError}
        shots={shots}
        selectedIndices={selectedIndices}
        onStartNew={resetToWelcome}
        onOpenDownloadPage={(sessionId) =>
          handleOpenSessionFrom('welcome', sessionId, session.deviceId || deviceId)
        }
        onRetryVideo={handleRetryVideoEncode}
      />
    ) : (
      <WelcomePage
        settings={settings}
        brandName={effectiveBrandName}
        eventTitle={effectiveEventTitle}
        footerText={effectiveFooterText}
        theme={effectiveTheme}
        fontDisplay={effectiveFontDisplay}
        fontSizeScale={effectiveFontSize}
        userEmail={effectiveUserEmail}
        isAdmin={isAdminButtonVisible}
        isGuest={effectiveIsGuest}
        onStart={() => {
          void refreshSettings();
          seedStripDefaults();
          setStep('layout');
        }}
        onOpenGallery={() => setShowGallery(true)}
        onOpenAdmin={() => navigate('/admin')}
        onSaveDevicePreset={handleSaveDevicePreset}
        onResetDevicePreset={handleResetDevicePreset}
        onSwitchAccount={handleSwitchAccount}
      />
    )
  );
}
