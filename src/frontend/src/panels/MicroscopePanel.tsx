/**
 * Dockable USB Microscope / Bench Camera panel for TraceX Litar Broad.
 *
 * Streams live video from any USB microscope or webcam via `getUserMedia`,
 * supports freeze frame, digital zoom + pan, 90° rotation, H/V mirror,
 * precision SVG crosshair reticle, PNG download, and 1-click snapshot saving
 * straight into the active Repair Case Log. Falls back gracefully to loading
 * a local macro photo when no camera is attached or permission is denied.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconCamera,
  IconCameraOff,
  IconPlayerPause,
  IconPlayerPlay,
  IconRefresh,
  IconRotateClockwise,
  IconFlipHorizontal,
  IconFlipVertical,
  IconCrosshair,
  IconDownload,
  IconNotebook,
  IconPhotoUp,
  IconZoomReset,
  IconMessageChatbot,
} from '@tabler/icons-react';
import { useT } from '../i18n/react';
import { boardStore } from '../store/board-store';
import { repairLogStore } from '../store/repair-log-store';
import { attachImageToAssistant } from '../store/assistant-store';

interface CameraDevice {
  deviceId: string;
  label: string;
}

const MAX_SNAPSHOT_EDGE = 960;

export function MicroscopePanel() {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const frozenCanvasRef = useRef<HTMLCanvasElement>(null);
  const photoImgRef = useRef<HTMLImageElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [active, setActive] = useState(false);
  const [frozen, setFrozen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadedPhotoUrl, setLoadedPhotoUrl] = useState<string | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0); // 0 | 90 | 180 | 270
  const [mirrorX, setMirrorX] = useState(false);
  const [mirrorY, setMirrorY] = useState(false);
  const [showReticle, setShowReticle] = useState(true);

  const hasCameraApi =
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function';

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(tr => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setActive(false);
    setFrozen(false);
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!hasCameraApi || typeof navigator.mediaDevices.enumerateDevices !== 'function') return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const cams = list
        .filter(d => d.kind === 'videoinput')
        .map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${i + 1}`,
        }));
      setDevices(cams);
      if (cams.length > 0 && !cams.some(c => c.deviceId === selectedDeviceId)) {
        setSelectedDeviceId(cams[0].deviceId);
      }
    } catch {
      /* browser may restrict enumeration before permission */
    }
  }, [hasCameraApi, selectedDeviceId]);

  useEffect(() => {
    void refreshDevices();
    return () => {
      stopStream();
    };
  }, [stopStream]); // eslint-disable-line react-hooks/exhaustive-deps

  const startCamera = useCallback(async (deviceId?: string) => {
    if (!hasCameraApi) {
      setErrorMsg(t('microscope.error.unsupported', 'Camera access is not available in this browser context. Load a bench photo instead.'));
      return;
    }
    stopStream();
    setErrorMsg(null);
    setLoadedPhotoUrl(null);
    try {
      const id = deviceId ?? selectedDeviceId;
      const constraints: MediaStreamConstraints = {
        video: id
          ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setActive(true);
      setFrozen(false);
      void refreshDevices();
    } catch (err) {
      const msgText = err instanceof Error ? err.message : String(err);
      setErrorMsg(t('microscope.error.open', 'Could not open camera: {reason}', { reason: msgText }));
      setActive(false);
    }
  }, [hasCameraApi, refreshDevices, selectedDeviceId, stopStream, t]);

  const toggleFreeze = useCallback(() => {
    if (!active) return;
    if (!frozen && videoRef.current && frozenCanvasRef.current) {
      const v = videoRef.current;
      const c = frozenCanvasRef.current;
      c.width = v.videoWidth || 1280;
      c.height = v.videoHeight || 720;
      const ctx = c.getContext('2d');
      if (ctx) ctx.drawImage(v, 0, 0, c.width, c.height);
      setFrozen(true);
    } else {
      setFrozen(false);
    }
  }, [active, frozen]);

  const handlePhotoSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stopStream();
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLoadedPhotoUrl(reader.result);
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };
    reader.readAsDataURL(file);
  }, [stopStream]);

  const hasFrame = active || !!loadedPhotoUrl;

  const renderCaptureCanvas = useCallback((maxEdge?: number): HTMLCanvasElement | null => {
    let src: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement | null = null;
    let sw = 0;
    let sh = 0;
    if (frozen && frozenCanvasRef.current && frozenCanvasRef.current.width > 0) {
      src = frozenCanvasRef.current;
      sw = frozenCanvasRef.current.width;
      sh = frozenCanvasRef.current.height;
    } else if (active && videoRef.current && videoRef.current.videoWidth > 0) {
      src = videoRef.current;
      sw = videoRef.current.videoWidth;
      sh = videoRef.current.videoHeight;
    } else if (loadedPhotoUrl && photoImgRef.current && photoImgRef.current.naturalWidth > 0) {
      src = photoImgRef.current;
      sw = photoImgRef.current.naturalWidth;
      sh = photoImgRef.current.naturalHeight;
    }
    if (!src || !sw || !sh) return null;

    const quarter = rotation === 90 || rotation === 270;
    const baseW = quarter ? sh : sw;
    const baseH = quarter ? sw : sh;
    const scaleDown = maxEdge && Math.max(baseW, baseH) > maxEdge ? maxEdge / Math.max(baseW, baseH) : 1;

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(baseW * scaleDown));
    canvas.height = Math.max(1, Math.round(baseH * scaleDown));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.save();
    ctx.translate(canvas.width / 2 + pan.x * scaleDown, canvas.height / 2 + pan.y * scaleDown);
    ctx.scale((mirrorX ? -1 : 1) * zoom, (mirrorY ? -1 : 1) * zoom);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(src, (-sw * scaleDown) / 2, (-sh * scaleDown) / 2, sw * scaleDown, sh * scaleDown);
    ctx.restore();
    return canvas;
  }, [active, frozen, loadedPhotoUrl, mirrorX, mirrorY, pan.x, pan.y, rotation, zoom]);

  const handleSaveToLog = useCallback(() => {
    const canvas = renderCaptureCanvas(MAX_SNAPSHOT_EDGE);
    if (!canvas) {
      boardStore.addToast(t('microscope.toast.noFrame', 'No camera frame or photo to capture yet.'), 'info');
      return;
    }
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    const activeTab = boardStore.activeTab;
    const selectedTarget = boardStore.selectedPart?.name || boardStore.selection.highlightedNet || '';
    const rCase = repairLogStore.ensureActiveCase(activeTab?.fileName);
    const ok = repairLogStore.addPhoto(rCase.id, {
      dataUrl,
      caption: selectedTarget
        ? `${selectedTarget} — ${new Date().toLocaleTimeString()}`
        : `Microscope — ${new Date().toLocaleTimeString()}`,
      target: selectedTarget || undefined,
    });
    if (ok) {
      boardStore.addToast(t('microscope.toast.saved', 'Snapshot saved to Repair Log ({title}).', { title: rCase.title }), 'info');
    } else {
      boardStore.addToast(t('microscope.toast.limitReached', 'Could not save snapshot (limit of 6 photos per case or storage full).'), 'error');
    }
  }, [renderCaptureCanvas, t]);

  const handleDownload = useCallback(() => {
    const canvas = renderCaptureCanvas();
    if (!canvas) {
      boardStore.addToast(t('microscope.toast.noFrame', 'No camera frame or photo to capture yet.'), 'info');
      return;
    }
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `tracex-microscope-${Date.now()}.png`;
    a.click();
  }, [renderCaptureCanvas, t]);

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
    setMirrorX(false);
    setMirrorY(false);
  }, []);

  const transformCss = `translate(${pan.x}px, ${pan.y}px) scale(${mirrorX ? -zoom : zoom}, ${mirrorY ? -zoom : zoom}) rotate(${rotation}deg)`;

  return (
    <div className="microscope-panel" data-testid="microscope-panel">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handlePhotoSelect}
      />

      <div className="microscope-toolbar">
        <select
          className="microscope-select"
          value={selectedDeviceId}
          aria-label={t('microscope.device', 'Camera device')}
          onChange={e => {
            const next = e.target.value;
            setSelectedDeviceId(next);
            if (active) void startCamera(next);
          }}
        >
          {devices.length === 0 ? (
            <option value="">{t('microscope.noDevice', 'Default / no camera')}</option>
          ) : (
            devices.map(d => (
              <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
            ))
          )}
        </select>

        <button
          type="button"
          className="toolbar-btn toolbar-quiet"
          title={t('microscope.refresh', 'Refresh camera list')}
          aria-label={t('microscope.refresh', 'Refresh camera list')}
          onClick={() => void refreshDevices()}
        >
          <IconRefresh size={15} />
        </button>

        <button
          type="button"
          className={`toolbar-btn${active ? ' active' : ''}`}
          data-testid="microscope-toggle"
          onClick={() => (active ? stopStream() : void startCamera())}
        >
          {active ? <IconCameraOff size={15} /> : <IconCamera size={15} />}
          <span>{active ? t('microscope.stop', 'Stop') : t('microscope.start', 'Start')}</span>
        </button>

        <button
          type="button"
          className="toolbar-btn toolbar-quiet"
          disabled={!active}
          onClick={toggleFreeze}
          title={frozen ? t('microscope.resume', 'Resume live feed') : t('microscope.freeze', 'Freeze frame')}
        >
          {frozen ? <IconPlayerPlay size={15} /> : <IconPlayerPause size={15} />}
          <span>{frozen ? t('microscope.resumeShort', 'Resume') : t('microscope.freezeShort', 'Freeze')}</span>
        </button>

        <button
          type="button"
          className="toolbar-btn toolbar-quiet"
          data-testid="microscope-load-photo"
          onClick={() => fileInputRef.current?.click()}
          title={t('microscope.loadPhoto', 'Load bench photo')}
        >
          <IconPhotoUp size={15} />
          <span>{t('microscope.loadPhotoShort', 'Photo')}</span>
        </button>

        <div className="microscope-spacer" />

        <label className="microscope-zoom-wrap">
          <span>{zoom.toFixed(2).replace(/\.00$/, '')}×</span>
          <input
            type="range"
            min={1}
            max={5}
            step={0.25}
            value={zoom}
            aria-label={t('microscope.zoom', 'Digital zoom')}
            onChange={e => setZoom(parseFloat(e.target.value))}
          />
        </label>

        <button
          type="button"
          className="toolbar-btn toolbar-quiet"
          title={t('microscope.rotate', 'Rotate 90°')}
          aria-label={t('microscope.rotate', 'Rotate 90°')}
          onClick={() => setRotation(r => (r + 90) % 360)}
        >
          <IconRotateClockwise size={15} />
        </button>
        <button
          type="button"
          className={`toolbar-btn toolbar-quiet${mirrorX ? ' active' : ''}`}
          title={t('microscope.mirrorH', 'Mirror horizontally')}
          aria-label={t('microscope.mirrorH', 'Mirror horizontally')}
          onClick={() => setMirrorX(v => !v)}
        >
          <IconFlipHorizontal size={15} />
        </button>
        <button
          type="button"
          className={`toolbar-btn toolbar-quiet${mirrorY ? ' active' : ''}`}
          title={t('microscope.mirrorV', 'Mirror vertically')}
          aria-label={t('microscope.mirrorV', 'Mirror vertically')}
          onClick={() => setMirrorY(v => !v)}
        >
          <IconFlipVertical size={15} />
        </button>
        <button
          type="button"
          className={`toolbar-btn toolbar-quiet${showReticle ? ' active' : ''}`}
          title={t('microscope.reticle', 'Crosshair reticle')}
          aria-label={t('microscope.reticle', 'Crosshair reticle')}
          onClick={() => setShowReticle(v => !v)}
        >
          <IconCrosshair size={15} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-quiet"
          title={t('microscope.reset', 'Reset view')}
          aria-label={t('microscope.reset', 'Reset view')}
          onClick={resetView}
        >
          <IconZoomReset size={15} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-quiet"
          data-testid="microscope-snap-log"
          disabled={!hasFrame}
          title={t('microscope.saveToLog', 'Save snapshot to Repair Log')}
          onClick={handleSaveToLog}
        >
          <IconNotebook size={15} />
          <span>{t('microscope.saveShort', 'Log')}</span>
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-quiet"
          data-testid="microscope-send-ai"
          disabled={!hasFrame}
          title={t('microscope.sendToAi', 'Send snapshot to AI Assistant')}
          onClick={() => {
            const canvas = renderCaptureCanvas(MAX_SNAPSHOT_EDGE);
            if (!canvas) {
              boardStore.addToast(t('microscope.toast.noFrame', 'No camera frame or photo to capture yet.'), 'info');
              return;
            }
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            const selectedTarget = boardStore.selectedPart?.name || boardStore.selection.highlightedNet || '';
            const caption = selectedTarget
              ? `${selectedTarget} — ${new Date().toLocaleTimeString()}`
              : `Microscope — ${new Date().toLocaleTimeString()}`;
            const prompt = selectedTarget
              ? t('microscope.aiPromptPart', 'Inspect this microscope photo around {target} for corrosion, lifted pads, or solder faults.', { target: selectedTarget })
              : t('microscope.aiPromptGeneric', 'Inspect this microscope photo for corrosion, burn marks, lifted pads, or bridging.');
            void attachImageToAssistant({ dataUrl, caption, prompt });
          }}
        >
          <IconMessageChatbot size={15} />
          <span>{t('microscope.sendAiShort', 'AI')}</span>
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-quiet"
          data-testid="microscope-download"
          disabled={!hasFrame}
          title={t('microscope.download', 'Download PNG')}
          aria-label={t('microscope.download', 'Download PNG')}
          onClick={handleDownload}
        >
          <IconDownload size={15} />
        </button>
      </div>

      <div
        className={`microscope-stage${zoom > 1 ? ' is-pannable' : ''}`}
        onPointerDown={e => {
          if (zoom <= 1) return;
          dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={e => {
          if (!dragRef.current) return;
          setPan({
            x: dragRef.current.px + (e.clientX - dragRef.current.x),
            y: dragRef.current.py + (e.clientY - dragRef.current.y),
          });
        }}
        onPointerUp={e => {
          dragRef.current = null;
          try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        }}
      >
        <video
          ref={videoRef}
          className="microscope-media"
          style={{ display: active && !frozen ? 'block' : 'none', transform: transformCss }}
          muted
          playsInline
        />
        <canvas
          ref={frozenCanvasRef}
          className="microscope-media"
          style={{ display: active && frozen ? 'block' : 'none', transform: transformCss }}
        />
        {loadedPhotoUrl && (
          <img
            ref={photoImgRef}
            src={loadedPhotoUrl}
            alt={t('microscope.loadedAlt', 'Bench inspection photo')}
            className="microscope-media"
            style={{ transform: transformCss }}
            draggable={false}
          />
        )}

        {showReticle && hasFrame && (
          <svg className="microscope-reticle" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
            <line x1="100" y1="0" x2="100" y2="86" />
            <line x1="100" y1="114" x2="100" y2="200" />
            <line x1="0" y1="100" x2="86" y2="100" />
            <line x1="114" y1="100" x2="200" y2="100" />
            <circle cx="100" cy="100" r="14" />
            <circle cx="100" cy="100" r="2" className="microscope-reticle-dot" />
          </svg>
        )}

        {!hasFrame && (
          <div className="microscope-empty">
            <IconCamera size={36} stroke={1.4} />
            <h3>{t('microscope.emptyTitle', 'USB Microscope / Bench Camera')}</h3>
            <p>
              {errorMsg ??
                t('microscope.emptyDesc', 'Plug in a USB microscope or webcam and press Start, or load a close-up bench photo to inspect and attach snapshots to your Repair Log.')}
            </p>
            <div className="microscope-empty-actions">
              <button type="button" className="home-open-btn home-open-btn-primary" onClick={() => void startCamera()}>
                <IconCamera size={16} />
                <span>{t('microscope.start', 'Start')}</span>
              </button>
              <button type="button" className="home-open-btn" onClick={() => fileInputRef.current?.click()}>
                <IconPhotoUp size={16} />
                <span>{t('microscope.loadPhoto', 'Load bench photo')}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
