/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {useCallback, useEffect, useRef, useState} from 'react';
import {AdminPage} from './components/AdminPage.tsx';
import {CapturePage, type CapturedShot} from './components/CapturePage.tsx';
import {EditPhotosPage} from './components/EditPhotosPage.tsx';
import {LayoutSelectPage} from './components/LayoutSelectPage.tsx';
import {OutputPage} from './components/OutputPage.tsx';
import {SelectPhotosPage} from './components/SelectPhotosPage.tsx';
import {SessionDownloadPage} from './components/SessionDownloadPage.tsx';
import {WelcomePage} from './components/WelcomePage.tsx';
import {
  createBoothSession,
  fetchBoothSession,
  fetchBoothSettings,
  finalizeBoothSession,
  uploadSessionMedia,
  type ApiError,
} from './lib/api.ts';
import {testFirestoreConnection} from './lib/firebase.ts';
import {
  saveSessionAssetToFirestore,
  saveSessionToFirestore,
} from './lib/firebaseSessions.ts';
import {renderFinalStrip} from './lib/stripRenderer.ts';
import {renderVideoStrip} from './lib/videoStripRenderer.ts';
import {
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  getLayoutById,
  type BoothSession,
  type BoothSettings,
  type BoothTheme,
  type BorderColorId,
  type FilterId,
  type LayoutId,
} from './shared/types.ts';

type BoothStep = 'welcome' | 'layout' | 'capture' | 'select' | 'edit' | 'output';

type AppRoute =
  | {kind: 'booth'}
  | {kind: 'admin'}
  | {kind: 'session'; sessionId: string};

function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/admin') {
    return {kind: 'admin'};
  }
  const sessionMatch = clean.match(/^\/session\/([a-zA-Z0-9_-]{8,48})$/);
  if (sessionMatch) {
    return {kind: 'session', sessionId: decodeURIComponent(sessionMatch[1])};
  }
  return {kind: 'booth'};
}

function getFontStack(font: BoothTheme['fontDisplay']): string {
  switch (font) {
    case 'Playfair Display':
      return '"Playfair Display", Georgia, serif';
    case 'Outfit':
      return '"Outfit", system-ui, sans-serif';
    case 'Bricolage Grotesque':
      return '"Bricolage Grotesque", system-ui, sans-serif';
    case 'DM Sans':
      return '"DM Sans", system-ui, sans-serif';
    case 'Fraunces':
    default:
      return '"Fraunces", Georgia, serif';
  }
}

export function applyThemeToDocument(theme: BoothTheme): void {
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
  root.setProperty('--theme-font-display', getFontStack(theme.fontDisplay));
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname)
  );
  const [settings, setSettings] = useState<BoothSettings>(DEFAULT_SETTINGS);

  const [step, setStep] = useState<BoothStep>('welcome');
  const [selectedLayout, setSelectedLayout] = useState<LayoutId | null>(null);
  const [shots, setShots] = useState<CapturedShot[]>([]);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [filterId, setFilterId] = useState<FilterId>('original');
  const [borderColorId, setBorderColorId] = useState<BorderColorId>(
    DEFAULT_THEME.defaultBorderColor
  );

  const [session, setSession] = useState<BoothSession | null>(null);
  const [finalImageDataUrl, setFinalImageDataUrl] = useState<string>('');
  const [finalVideoUrl, setFinalVideoUrl] = useState<string>('');
  const [finalVideoFilename, setFinalVideoFilename] = useState<string>('moving-strip.webm');
  const [isEncodingVideo, setIsEncodingVideo] = useState<boolean>(false);
  const [videoEncodeError, setVideoEncodeError] = useState<string>('');
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string>('');
  const [uploadingCount, setUploadingCount] = useState<number>(0);

  const sessionPromiseRef = useRef<Promise<BoothSession> | null>(null);
  const activeShotsRef = useRef<CapturedShot[]>([]);
  const finalVideoUrlRef = useRef<string>('');

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, '', path);
    setRoute(parseRoute(path));
    window.scrollTo({top: 0, behavior: 'instant'});
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    applyThemeToDocument(settings.theme || DEFAULT_THEME);
  }, [settings.theme]);

  useEffect(() => {
    const brand = (settings.brandName || "Sammy's").trim();
    document.title = `${brand} — Event Photo Booth`;
  }, [settings.brandName]);

  const refreshSettings = useCallback(async () => {
    try {
      const latest = await fetchBoothSettings();
      setSettings(latest);
    } catch {
      // Keep default/previous settings if offline
    }
  }, []);

  useEffect(() => {
    void refreshSettings();
    void testFirestoreConnection();
  }, [refreshSettings]);

  const cleanupShots = useCallback(() => {
    for (const s of activeShotsRef.current) {
      URL.revokeObjectURL(s.photoUrl);
    }
    activeShotsRef.current = [];
  }, []);

  const resetToWelcome = useCallback(() => {
    cleanupShots();
    if (finalVideoUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(finalVideoUrlRef.current);
    }
    finalVideoUrlRef.current = '';
    setShots([]);
    setSelectedIndices([]);
    setSelectedLayout(null);
    setFilterId('original');
    setBorderColorId(settings.theme?.defaultBorderColor || 'white');
    setSession(null);
    sessionPromiseRef.current = null;
    setFinalImageDataUrl('');
    setFinalVideoUrl('');
    setFinalVideoFilename('moving-strip.webm');
    setIsEncodingVideo(false);
    setVideoEncodeError('');
    setExportError('');
    setUploadingCount(0);
    setStep('welcome');
    void refreshSettings();
  }, [cleanupShots, refreshSettings, settings.theme?.defaultBorderColor]);

  // Upload captured shots to local server / IndexedDB for backup (only chosen strips are shared for download)
  const uploadShotAssets = useCallback(
    async (sessionId: string, captured: CapturedShot[]) => {
      for (const shot of captured) {
        try {
          await uploadSessionMedia({
            sessionId,
            kind: 'photo',
            index: shot.index,
            blob: shot.photoBlob,
            filename: `photo-${shot.index}.jpg`,
          });
        } catch {
          // Continue uploading remaining items
        } finally {
          setUploadingCount((c) => Math.max(0, c - 1));
        }
      }

      for (const shot of captured) {
        if (!shot.videoBlob) continue;
        const ext = shot.videoMimeType.includes('mp4') ? 'mp4' : 'webm';
        try {
          await uploadSessionMedia({
            sessionId,
            kind: 'video',
            index: shot.index,
            blob: shot.videoBlob,
            filename: `video-${shot.index}.${ext}`,
            durationMs: shot.videoDurationMs,
          });
        } catch {
          // Continue uploading remaining items
        } finally {
          setUploadingCount((c) => Math.max(0, c - 1));
        }
      }

      try {
        const refreshed = await fetchBoothSession(sessionId);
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
    []
  );

  // Upload all 9 photos & 9 video clips in the background as soon as capture completes
  const startBackgroundUploads = useCallback(
    (layoutId: LayoutId, captured: CapturedShot[]) => {
      const promise = createBoothSession(layoutId).then((created) => {
        setSession(created);
        return created;
      });
      sessionPromiseRef.current = promise;

      const totalUploads = captured.reduce(
        (acc, shot) => acc + 1 + (shot.videoBlob ? 1 : 0),
        0
      );
      setUploadingCount(totalUploads);

      void (async () => {
        let created: BoothSession;
        try {
          created = await promise;
        } catch {
          setUploadingCount(0);
          return;
        }

        await uploadShotAssets(created.id, captured);
      })();
    },
    [uploadShotAssets]
  );

  const handleCaptureComplete = useCallback(
    (captured: CapturedShot[]) => {
      cleanupShots();
      activeShotsRef.current = captured;
      setShots(captured);
      setSelectedIndices([]);
      setBorderColorId(settings.theme?.defaultBorderColor || 'white');
      setStep('select');
      const activeLayout = selectedLayout || settings.enabledLayouts[0] || 'strip-4';
      startBackgroundUploads(activeLayout, captured);
    },
    [cleanupShots, selectedLayout, settings.enabledLayouts, settings.theme?.defaultBorderColor, startBackgroundUploads]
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
          // Replace the last slot so users can effortlessly swap photos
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
    setIsExporting(true);
    setExportError('');

    try {
      const imageSources = selectedIndices
        .map((idx) => shots.find((s) => s.index === idx)?.photoUrl)
        .filter((url): url is string => Boolean(url));

      const {blob, dataUrl} = await renderFinalStrip({
        layoutId,
        filterId,
        borderColorId,
        imageSources,
        eventTitle: settings.eventTitle,
        footerText: settings.layoutFooterText,
        fontDisplay: settings.theme?.fontDisplay || 'Fraunces',
      });

      setFinalImageDataUrl(dataUrl);

      const finalizeWithSession = async (targetSession: BoothSession): Promise<BoothSession> => {
        await uploadSessionMedia({
          sessionId: targetSession.id,
          kind: 'final',
          blob,
          filename: 'final.png',
        });

        return finalizeBoothSession({
          sessionId: targetSession.id,
          layoutId,
          filterId,
          borderColorId,
          selectedIndices,
          eventTitle: settings.eventTitle,
          layoutFooterText: settings.layoutFooterText,
        });
      };

      let currentSession: BoothSession;
      if (sessionPromiseRef.current) {
        try {
          currentSession = await sessionPromiseRef.current;
        } catch {
          currentSession = await createBoothSession(layoutId);
          sessionPromiseRef.current = Promise.resolve(currentSession);
        }
      } else {
        currentSession = await createBoothSession(layoutId);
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
        if (!isNotFound) {
          throw err;
        }

        // Recover seamlessly by creating a fresh session and re-uploading shots
        const freshSession = await createBoothSession(layoutId);
        sessionPromiseRef.current = Promise.resolve(freshSession);
        setSession(freshSession);
        if (shots.length > 0) {
          const totalUploads = shots.reduce(
            (acc, shot) => acc + 1 + (shot.videoBlob ? 1 : 0),
            0
          );
          setUploadingCount((prev) => Math.max(prev, totalUploads));
          void uploadShotAssets(freshSession.id, shots);
        }
        finalized = await finalizeWithSession(freshSession);
      }

      setSession(finalized);
      if (finalVideoUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(finalVideoUrlRef.current);
      }
      finalVideoUrlRef.current = '';
      setFinalVideoUrl('');
      setVideoEncodeError('');
      setIsEncodingVideo(true);
      setStep('output');

      // Persist finalized session record & compressed final photo strip to Firestore for cross-device QR downloads
      void (async () => {
        try {
          await saveSessionToFirestore(finalized, {
            photoCount: selectedIndices.length,
            videoCount: selectedIndices.filter((idx) =>
              Boolean(shots.find((s) => s.index === idx)?.videoBlob)
            ).length,
          });
          await saveSessionAssetToFirestore({
            sessionId: finalized.id,
            kind: 'final',
            filename: 'final.jpg',
            blob,
          });
        } catch (err) {
          console.warn('Could not save session to Firestore:', err);
        }
      })();

      // Encode the downloadable moving video photo strip from the CHOSEN shots only
      const chosenSlots = selectedIndices.map((idx) => {
        const shot = shots.find((s) => s.index === idx);
        return {
          photoUrl: shot?.photoUrl,
          videoBlob: shot?.videoBlob || null,
          durationMs: shot?.videoDurationMs,
        };
      });

      void (async () => {
        try {
          const rendered = await renderVideoStrip({
            layoutId,
            filterId,
            borderColorId,
            slots: chosenSlots,
            eventTitle: settings.eventTitle,
            footerText: settings.layoutFooterText,
            fontDisplay: settings.theme?.fontDisplay || 'Fraunces',
          });

          const localUrl = URL.createObjectURL(rendered.blob);
          if (finalVideoUrlRef.current.startsWith('blob:')) {
            URL.revokeObjectURL(finalVideoUrlRef.current);
          }
          finalVideoUrlRef.current = localUrl;
          const filename = `final-video.${rendered.extension}`;
          setFinalVideoUrl(localUrl);
          setFinalVideoFilename(filename);

          const uploadRes = await uploadSessionMedia({
            sessionId: finalized.id,
            kind: 'final-video',
            blob: rendered.blob,
            filename,
            durationMs: rendered.durationMs,
          }).catch(() => null);

          await saveSessionAssetToFirestore({
            sessionId: finalized.id,
            kind: 'final-video',
            filename,
            blob: rendered.blob,
            durationMs: rendered.durationMs,
          }).catch((err) => {
            console.warn('Could not save moving strip video to Firestore:', err);
          });

          setSession((prev) => {
            if (!prev || prev.id !== finalized.id) return prev;
            return {
              ...prev,
              finalVideo: {
                filename,
                mimeType: rendered.mimeType,
                size: rendered.blob.size,
                durationMs: rendered.durationMs,
                url: uploadRes?.url || localUrl,
                downloadUrl: uploadRes?.downloadUrl || localUrl,
              },
            };
          });
        } catch (err) {
          setVideoEncodeError(
            err instanceof Error
              ? err.message
              : 'Could not create moving video strip.'
          );
        } finally {
          setIsEncodingVideo(false);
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
    borderColorId,
    filterId,
    selectedIndices,
    selectedLayout,
    settings.enabledLayouts,
    settings.eventTitle,
    settings.layoutFooterText,
    settings.theme?.fontDisplay,
    shots,
    uploadShotAssets,
  ]);

  if (route.kind === 'admin') {
    return (
      <AdminPage
        onSettingsUpdated={(updated) => setSettings(updated)}
        onThemePreview={(theme) => applyThemeToDocument(theme)}
        onGoToBooth={() => {
          void refreshSettings();
          navigate('/');
        }}
        onOpenSession={(sessionId) => navigate(`/session/${sessionId}`)}
      />
    );
  }

  if (route.kind === 'session') {
    return (
      <SessionDownloadPage
        sessionId={route.sessionId}
        brandName={settings.brandName || "Sammy's"}
        onGoHome={() => {
          void refreshSettings();
          navigate('/');
        }}
      />
    );
  }

  const activeLayout: LayoutId =
    selectedLayout || settings.enabledLayouts[0] || 'strip-4';

  if (step === 'welcome') {
    return (
      <WelcomePage
        settings={settings}
        onStart={() => {
          void refreshSettings();
          setStep('layout');
        }}
      />
    );
  }

  if (step === 'layout') {
    return (
      <LayoutSelectPage
        settings={settings}
        selectedLayout={selectedLayout}
        onSelect={setSelectedLayout}
        onBack={() => setStep('welcome')}
        onContinue={() => {
          if (selectedLayout) {
            setStep('capture');
          }
        }}
      />
    );
  }

  if (step === 'capture') {
    return (
      <CapturePage
        settings={settings}
        onComplete={handleCaptureComplete}
        onCancel={() => setStep('layout')}
      />
    );
  }

  if (step === 'select') {
    return (
      <SelectPhotosPage
        settings={settings}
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
    return (
      <EditPhotosPage
        settings={settings}
        layoutId={activeLayout}
        shots={shots}
        selectedIndices={selectedIndices}
        filterId={filterId}
        borderColorId={borderColorId}
        isExporting={isExporting}
        exportError={exportError}
        onSelectFilter={setFilterId}
        onSelectBorderColor={setBorderColorId}
        onBack={() => setStep('select')}
        onProceed={() => void handleFinishAndSave()}
      />
    );
  }

  return session ? (
    <OutputPage
      session={session}
      brandName={settings.brandName || "Sammy's"}
      layoutId={activeLayout}
      filterId={filterId}
      borderColorId={borderColorId}
      eventTitle={settings.eventTitle}
      footerText={settings.layoutFooterText}
      finalImageDataUrl={finalImageDataUrl}
      finalVideoUrl={finalVideoUrl}
      finalVideoFilename={finalVideoFilename}
      isEncodingVideo={isEncodingVideo}
      videoEncodeError={videoEncodeError}
      shots={shots}
      selectedIndices={selectedIndices}
      onStartNew={resetToWelcome}
      onOpenDownloadPage={(sessionId) => navigate(`/session/${sessionId}`)}
    />
  ) : (
    <WelcomePage
      settings={settings}
      onStart={() => setStep('layout')}
    />
  );
}
