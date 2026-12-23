import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Film } from 'lucide-react';
import { SAMPLE_CASES } from './data/sampleCases';
import {
  buildMixedAudioBuffer,
  decodeVoiceFile,
  RealtimeAudioPlayer,
} from './engine/audioEngine';
import { DocumentaryEngine } from './engine/docEngine';
import { drawWorldMap } from './engine/mapaRenderer';
import {
  cortes,
  estimarDuracion,
  normalizeStyle,
  puntosHistoria,
  validarGuion,
} from './engine/math';
import { exportDocumentaryMp4, triggerDownload } from './engine/videoExporter';
import type {
  AudioState,
  EstiloMapa,
  ExportProgress,
  Guion,
  PhotoAsset,
  PlannedScene,
} from './types/documentary';
import { PlayerStage } from './components/PlayerStage';
import { RightSidebar, type SidebarTab } from './components/RightSidebar';
import { ContactSheetModal } from './components/ContactSheetModal';
import { ExportModal } from './components/ExportModal';

const STORAGE_KEY = 'atlas_documental_active_v1';

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen.'));
    img.src = url;
  });
}

function getInitialCase() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as { caseId?: string; guion?: Guion };
      if (parsed.guion && Array.isArray(parsed.guion.escenas) && parsed.guion.escenas.length > 0) {
        return {
          caseId: parsed.caseId || 'custom',
          guion: parsed.guion,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    caseId: SAMPLE_CASES[0].id,
    guion: SAMPLE_CASES[0].guion,
  };
}

export default function App() {
  const initial = useMemo(() => getInitialCase(), []);
  const [activeCaseId, setActiveCaseId] = useState<string>(initial.caseId);
  const [guion, setGuion] = useState<Guion>(initial.guion);
  const [jsonText, setJsonText] = useState<string>(() => JSON.stringify(initial.guion, null, 2));
  const [parseError, setParseError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<SidebarTab>('fotos');

  // Assets
  const [photos, setPhotos] = useState<Map<string, PhotoAsset>>(() => new Map());
  const [customMapImage, setCustomMapImage] = useState<HTMLImageElement | null>(null);
  const [customMapName, setCustomMapName] = useState<string | null>(null);
  const [customMapVersion, setCustomMapVersion] = useState<number>(0);

  // Audio
  const [audioState, setAudioState] = useState<AudioState | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isDecodingAudio, setIsDecodingAudio] = useState(false);
  const [sfxEnabled, setSfxEnabled] = useState(true);

  // Engine & playback
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<DocumentaryEngine | null>(null);
  const mapCacheRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const audioPlayerRef = useRef<RealtimeAudioPlayer>(new RealtimeAudioPlayer());
  const mixedAudioRef = useRef<AudioBuffer | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameWallRef = useRef<number>(0);
  const timeRef = useRef<number>(0);
  const didInitialJumpRef = useRef(false);

  const [fontsReady, setFontsReady] = useState(false);
  const [isRenderingMap, setIsRenderingMap] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [scenes, setScenes] = useState<PlannedScene[]>([]);
  const [totalDuration, setTotalDuration] = useState(60);

  // Modals
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetData, setSheetData] = useState<{
    canvas: HTMLCanvasElement | null;
    timestamps: number[];
  }>({ canvas: null, timestamps: [] });
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  // Wait once for Google Fonts so canvas typography matches motor.py & screenshots
  useEffect(() => {
    let alive = true;
    document.fonts.ready.then(() => {
      if (alive) setFontsReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Persist script edits cleanly
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ caseId: activeCaseId, guion }));
    } catch {
      // ignore quota errors
    }
  }, [activeCaseId, guion]);

  // Compute cuts & total duration
  const { marcas, total } = useMemo(() => {
    const dur = audioState ? audioState.duration : estimarDuracion(guion.escenas);
    const sil = audioState ? audioState.silences : [];
    const m = cortes(guion.escenas, dur, sil);
    return { marcas: m, total: dur };
  }, [guion.escenas, audioState]);

  // Validation
  const validation = useMemo(() => {
    const keys = new Set<string>();
    photos.forEach((_, k) => keys.add(k));
    const base = validarGuion(guion, marcas, keys);
    if (parseError) {
      return { ...base, valid: false, errors: [parseError, ...base.errors] };
    }
    return base;
  }, [guion, marcas, photos, parseError]);

  const photoPrompts = useMemo(() => {
    const found = SAMPLE_CASES.find((c) => c.id === activeCaseId);
    return found ? found.sugerenciasFotos : {};
  }, [activeCaseId]);

  const drawCurrentFrame = useCallback((t: number) => {
    const engine = engineRef.current;
    const canvas = canvasRef.current;
    if (!engine || !canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    engine.renderFrame(ctx, t);
  }, []);

  // Build Natural Earth map + DocumentaryEngine when script/style/photos/audio change
  useEffect(() => {
    let cancelled = false;
    const { puntos, isWorld } = puntosHistoria(guion);
    const style = normalizeStyle(guion.color);
    const mapKey = `${JSON.stringify(puntos)}|${isWorld}|${style}|${customMapVersion}|${fontsReady ? 1 : 0}`;

    const build = async () => {
      let mapCanvas = mapCacheRef.current?.key === mapKey ? mapCacheRef.current.canvas : null;
      if (!mapCanvas) {
        setIsRenderingMap(true);
        // Yield briefly so UI renders spinner smoothly
        await new Promise((r) => setTimeout(r, 16));
        if (cancelled) return;
        const result = drawWorldMap(puntos, style, !isWorld, customMapImage);
        mapCanvas = result.canvas;
        mapCacheRef.current = { key: mapKey, canvas: mapCanvas };
      }

      if (cancelled) return;
      const engine = new DocumentaryEngine(guion, mapCanvas, marcas, photos);
      engineRef.current = engine;
      setScenes(engine.escenas);
      setTotalDuration(engine.total);

      // Build mixed audio buffer for smooth playback & export
      mixedAudioRef.current = null;
      buildMixedAudioBuffer(audioState?.buffer ?? null, engine.total, marcas, guion, sfxEnabled)
        .then((buf) => {
          if (!cancelled) mixedAudioRef.current = buf;
        })
        .catch(() => {});

      // On very first paint, land cleanly on an iconic scene showing the map, gold Spain & pinned cards
      let startT = Math.min(timeRef.current, engine.total);
      if (!didInitialJumpRef.current && engine.escenas.length > 0) {
        didInitialJumpRef.current = true;
        const targetScene =
          engine.escenas.length >= 2 && !engine.escenas[1].mapa
            ? engine.escenas[1]
            : engine.escenas[0];
        startT = targetScene.T + targetScene.d * 0.78;
      }
      timeRef.current = startT;
      setCurrentTime(startT);
      drawCurrentFrame(startT);
      setIsRenderingMap(false);
    };

    build();
    return () => {
      cancelled = true;
    };
  }, [guion, marcas, photos, customMapImage, customMapVersion, fontsReady, audioState, sfxEnabled, drawCurrentFrame]);

  // Playback loop synced to WebAudio clock when audio buffer is active
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      audioPlayerRef.current.stop();
      return;
    }

    let cancelled = false;
    lastFrameWallRef.current = performance.now();

    const startAudio = async () => {
      const engine = engineRef.current;
      if (!engine) return;
      if (timeRef.current >= engine.total - 0.15) {
        timeRef.current = 0;
        setCurrentTime(0);
      }
      if (!mixedAudioRef.current && (audioState?.buffer || sfxEnabled)) {
        try {
          mixedAudioRef.current = await buildMixedAudioBuffer(
            audioState?.buffer ?? null,
            engine.total,
            marcas,
            guion,
            sfxEnabled
          );
        } catch {
          // ignore
        }
      }
      if (!cancelled && mixedAudioRef.current && (audioState?.buffer || sfxEnabled)) {
        await audioPlayerRef.current.play(mixedAudioRef.current, timeRef.current);
      }
    };
    startAudio();

    const tick = (now: number) => {
      if (cancelled) return;
      const engine = engineRef.current;
      if (!engine) return;

      const audioT = audioPlayerRef.current.getCurrentTime();
      let nextT: number;
      if (audioT !== null) {
        nextT = audioT;
      } else {
        const dt = Math.min(0.1, (now - lastFrameWallRef.current) / 1000);
        nextT = timeRef.current + dt;
      }
      lastFrameWallRef.current = now;

      if (nextT >= engine.total) {
        timeRef.current = engine.total;
        setCurrentTime(engine.total);
        drawCurrentFrame(engine.total);
        setIsPlaying(false);
        return;
      }

      timeRef.current = nextT;
      setCurrentTime(nextT);
      drawCurrentFrame(nextT);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      audioPlayerRef.current.stop();
    };
  }, [isPlaying, audioState, sfxEnabled, marcas, guion, drawCurrentFrame]);

  // Keyboard shortcuts (Space to play/pause)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'textarea' || tag === 'input' || tag === 'select') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleSeek = useCallback(
    (t: number) => {
      const clamped = Math.min(totalDuration, Math.max(0, t));
      timeRef.current = clamped;
      setCurrentTime(clamped);
      drawCurrentFrame(clamped);
      if (isPlaying && mixedAudioRef.current && (audioState?.buffer || sfxEnabled)) {
        audioPlayerRef.current.play(mixedAudioRef.current, clamped).catch(() => {});
      }
    },
    [totalDuration, isPlaying, audioState, sfxEnabled, drawCurrentFrame]
  );

  const handleSelectCase = (id: string) => {
    if (id === 'custom') {
      setActiveCaseId('custom');
      return;
    }
    const found = SAMPLE_CASES.find((c) => c.id === id);
    if (!found) return;
    setIsPlaying(false);
    setParseError(null);
    setActiveCaseId(found.id);
    setGuion(found.guion);
    setJsonText(JSON.stringify(found.guion, null, 2));
    didInitialJumpRef.current = false;
  };

  const handleChangeMapStyle = (style: EstiloMapa) => {
    const next: Guion = { ...guion, color: style };
    setGuion(next);
    setJsonText(JSON.stringify(next, null, 2));
  };

  const handleApplyJson = () => {
    try {
      const parsed = JSON.parse(jsonText) as Guion;
      const check = validarGuion(parsed);
      if (!check.valid) {
        setParseError(check.errors[0]);
        return;
      }
      setParseError(null);
      setActiveCaseId('custom');
      setGuion(parsed);
      setIsPlaying(false);
      didInitialJumpRef.current = false;
    } catch (err) {
      setParseError(`Error de formato JSON: ${(err as Error).message}`);
    }
  };

  const handleUploadJsonFile = async (file: File) => {
    try {
      const txt = await file.text();
      setJsonText(txt);
      const parsed = JSON.parse(txt) as Guion;
      const check = validarGuion(parsed);
      if (!check.valid) {
        setParseError(check.errors[0]);
        return;
      }
      setParseError(null);
      setActiveCaseId('custom');
      setGuion(parsed);
      setIsPlaying(false);
      didInitialJumpRef.current = false;
    } catch (err) {
      setParseError(`No se pudo leer el archivo JSON: ${(err as Error).message}`);
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(guion, null, 2)], { type: 'application/json' });
    triggerDownload(blob, 'guion.json');
  };

  const handleUploadPhotoForSlot = async (archivo: string, file: File) => {
    try {
      const url = URL.createObjectURL(file);
      const img = await loadImage(url);
      const asset: PhotoAsset = {
        fileName: file.name,
        url,
        image: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
      };
      setPhotos((prev) => {
        const next = new Map(prev);
        const keyLower = archivo.trim().toLowerCase();
        const stem = keyLower.replace(/\.[^.]+$/, '');
        next.set(keyLower, asset);
        next.set(stem, asset);
        return next;
      });
    } catch {
      // ignore invalid image
    }
  };

  const handleUploadBatchPhotos = async (fileList: FileList) => {
    const files = Array.from(fileList);
    const allSlots = guion.escenas.flatMap((e) => (e.fotos || []).map((f) => f.archivo));
    const slotLowerMap = new Map<string, string>();
    const slotStemMap = new Map<string, string>();
    for (const s of allSlots) {
      const lw = s.trim().toLowerCase();
      slotLowerMap.set(lw, s);
      slotStemMap.set(lw.replace(/\.[^.]+$/, ''), s);
    }

    const nextMap = new Map(photos);
    const unmatched: File[] = [];

    for (const file of files) {
      const flw = file.name.trim().toLowerCase();
      const fstem = flw.replace(/\.[^.]+$/, '');
      const matchedSlot = slotLowerMap.get(flw) || slotStemMap.get(fstem);
      if (matchedSlot) {
        try {
          const url = URL.createObjectURL(file);
          const img = await loadImage(url);
          const asset: PhotoAsset = {
            fileName: file.name,
            url,
            image: img,
            width: img.naturalWidth,
            height: img.naturalHeight,
          };
          const mlw = matchedSlot.trim().toLowerCase();
          nextMap.set(mlw, asset);
          nextMap.set(mlw.replace(/\.[^.]+$/, ''), asset);
        } catch {
          // ignore
        }
      } else {
        unmatched.push(file);
      }
    }

    // Assign any remaining unmatched files sequentially to empty slots for effortless workflow
    const emptySlots = allSlots.filter((s) => {
      const lw = s.trim().toLowerCase();
      return !nextMap.has(lw) && !nextMap.has(lw.replace(/\.[^.]+$/, ''));
    });

    for (let i = 0; i < unmatched.length && i < emptySlots.length; i++) {
      const file = unmatched[i];
      const slot = emptySlots[i];
      try {
        const url = URL.createObjectURL(file);
        const img = await loadImage(url);
        const asset: PhotoAsset = {
          fileName: file.name,
          url,
          image: img,
          width: img.naturalWidth,
          height: img.naturalHeight,
        };
        const mlw = slot.trim().toLowerCase();
        nextMap.set(mlw, asset);
        nextMap.set(mlw.replace(/\.[^.]+$/, ''), asset);
      } catch {
        // ignore
      }
    }

    setPhotos(nextMap);
  };

  const handleRemovePhoto = (archivo: string) => {
    setPhotos((prev) => {
      const next = new Map(prev);
      const lw = archivo.trim().toLowerCase();
      const stem = lw.replace(/\.[^.]+$/, '');
      next.delete(lw);
      next.delete(stem);
      return next;
    });
  };

  const handleUploadCustomMap = async (file: File) => {
    try {
      const url = URL.createObjectURL(file);
      const img = await loadImage(url);
      setCustomMapImage(img);
      setCustomMapName(file.name);
      setCustomMapVersion((v) => v + 1);
    } catch {
      // ignore
    }
  };

  const handleClearCustomMap = () => {
    setCustomMapImage(null);
    setCustomMapName(null);
    setCustomMapVersion((v) => v + 1);
  };

  const handleUploadVoiceFile = async (file: File) => {
    setIsPlaying(false);
    setIsDecodingAudio(true);
    setAudioError(null);
    try {
      const decoded = await decodeVoiceFile(file);
      setAudioState(decoded);
      timeRef.current = 0;
      setCurrentTime(0);
    } catch {
      setAudioError('No se pudo decodificar este audio. Prueba con un archivo MP3, WAV o M4A válido.');
    } finally {
      setIsDecodingAudio(false);
    }
  };

  const handleOpenContactSheet = () => {
    setIsPlaying(false);
    const engine = engineRef.current;
    if (!engine) return;
    setSheetOpen(true);
    // Defer render by one frame so modal opens instantly
    setTimeout(() => {
      const res = engine.renderContactSheet();
      setSheetData({ canvas: res.canvas, timestamps: res.timestamps });
      // Restore current frame on main canvas
      drawCurrentFrame(timeRef.current);
    }, 20);
  };

  const handleExport = async () => {
    const engine = engineRef.current;
    if (!engine || isRenderingMap) return;
    setIsPlaying(false);

    const abort = new AbortController();
    exportAbortRef.current = abort;

    setExportProgress({
      active: true,
      phase: 'preparando',
      currentFrame: 0,
      totalFrames: Math.ceil(engine.total * 30),
      percent: 0,
      elapsedSec: 0,
      formatLabel: 'MP4 H.264 1080p',
    });

    try {
      const mixed =
        audioState?.buffer || sfxEnabled
          ? await buildMixedAudioBuffer(
              audioState?.buffer ?? null,
              engine.total,
              marcas,
              guion,
              sfxEnabled
            )
          : null;

      const result = await exportDocumentaryMp4(
        engine,
        mixed,
        guion.titulo || 'documental',
        (p) => setExportProgress(p),
        abort.signal
      );
      triggerDownload(result.blob, result.filename);
    } catch (err) {
      if (abort.signal.aborted) {
        setExportProgress(null);
      } else {
        setExportProgress((prev) => ({
          active: false,
          phase: 'error',
          currentFrame: prev?.currentFrame ?? 0,
          totalFrames: prev?.totalFrames ?? 1,
          percent: prev?.percent ?? 0,
          elapsedSec: prev?.elapsedSec ?? 0,
          formatLabel: prev?.formatLabel ?? 'MP4 1080p',
          error: (err as Error).message,
        }));
      }
    } finally {
      exportAbortRef.current = null;
      drawCurrentFrame(timeRef.current);
    }
  };

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-[#0e0f11] text-[#f0eee9]"
      data-style={normalizeStyle(guion.color)}
      data-case={activeCaseId}
    >
      {/* Clean 1-row, 3-zone top bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-6 border-b border-white/[0.08] bg-[#121418] px-4 lg:px-6">
        {/* Zone 1: Brand wordmark */}
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <Film className="h-4 w-4 text-[#d62826]" />
          <span className="font-display text-base font-bold tracking-tight text-white">
            Atlas Documental
          </span>
        </div>

        {/* Zone 2: Clean unboxed metadata of active documentary */}
        <div className="hidden min-w-0 items-center gap-2 text-xs text-[#9b9da2] md:flex">
          <span className="truncate text-[#e6e4de] font-medium">
            {guion.titulo || 'Sin título'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap tabular-nums">
            {guion.escenas.length} escenas
          </span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">1920×1080 · 30 fps</span>
        </div>

        {/* Zone 3: Primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExport}
            disabled={isRenderingMap || !validation.valid}
            className="flex h-9 items-center gap-2 rounded-md bg-[#d62826] px-4 text-xs font-semibold text-white transition hover:bg-[#be2220] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar MP4 1080p
          </button>
        </div>
      </header>

      {/* Main Split Workspace: Left 16:9 Canvas Stage + Right Controls Sidebar */}
      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <PlayerStage
          canvasRef={canvasRef}
          isPlaying={isPlaying}
          isRenderingMap={isRenderingMap}
          currentTime={currentTime}
          totalDuration={totalDuration}
          scenes={scenes}
          silences={audioState?.silences || []}
          sfxEnabled={sfxEnabled}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onSeek={handleSeek}
          onToggleSfx={() => setSfxEnabled((s) => !s)}
          onOpenContactSheet={handleOpenContactSheet}
        />

        <RightSidebar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          cases={SAMPLE_CASES}
          activeCaseId={activeCaseId}
          onSelectCase={handleSelectCase}
          guion={guion}
          jsonText={jsonText}
          onJsonTextChange={setJsonText}
          onApplyJson={handleApplyJson}
          onUploadJsonFile={handleUploadJsonFile}
          onDownloadJson={handleDownloadJson}
          onChangeMapStyle={handleChangeMapStyle}
          validation={validation}
          photos={photos}
          onUploadPhotoForSlot={handleUploadPhotoForSlot}
          onUploadBatchPhotos={handleUploadBatchPhotos}
          onRemovePhoto={handleRemovePhoto}
          customMapName={customMapName}
          onUploadCustomMap={handleUploadCustomMap}
          onClearCustomMap={handleClearCustomMap}
          audioState={audioState}
          audioError={audioError}
          isDecodingAudio={isDecodingAudio}
          onUploadVoiceFile={handleUploadVoiceFile}
          onRemoveVoice={() => setAudioState(null)}
          sfxEnabled={sfxEnabled}
          onToggleSfx={() => setSfxEnabled((s) => !s)}
          scenes={scenes}
          onSeek={handleSeek}
          photoPrompts={photoPrompts}
        />
      </main>

      <ContactSheetModal
        open={sheetOpen}
        sheetCanvas={sheetData.canvas}
        timestamps={sheetData.timestamps}
        scenes={scenes}
        onClose={() => setSheetOpen(false)}
        onJumpToTime={handleSeek}
      />

      <ExportModal
        progress={exportProgress}
        onCancel={() => exportAbortRef.current?.abort()}
        onClose={() => setExportProgress(null)}
      />
    </div>
  );
}
