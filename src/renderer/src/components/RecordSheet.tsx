import { useCallback, useEffect, useRef, useState } from 'react'
import { formatDuration } from '@renderer/editor/strip'

// The Record Video sheet: a live camera preview, Record, then Done. Done
// keeps the video; Cancel drops it, and asks first when there is one. If the
// sheet goes away while it records, the video is kept.

// H.264 with AAC also plays in QuickTime; plain MP4 can hold Opus sound.
const FORMATS = ['video/mp4;codecs=avc1.64002A,mp4a.40.2', 'video/mp4', 'video/webm']

type Phase = 'starting' | 'ready' | 'recording' | 'saving' | 'no-camera' | 'save-failed'

export function RecordSheet({
  onSave,
  onClose
}: {
  /** Stores the video; the sheet stays open with a retry if it rejects. */
  onSave: (video: File) => Promise<void>
  onClose: () => void
}): JSX.Element {
  const [phase, setPhase] = useState<Phase>('starting')
  const [seconds, setSeconds] = useState(0)
  const preview = useRef<HTMLVideoElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const video = useRef<File | null>(null)
  const discarded = useRef(false)
  const onSaveRef = useRef(onSave)
  onSaveRef.current = onSave
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    let current = true
    navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true })
      .then((media) => {
        if (!current) {
          media.getTracks().forEach((track) => track.stop())
          return
        }
        stream.current = media
        if (preview.current) preview.current.srcObject = media
        setPhase('ready')
      })
      .catch((error) => {
        console.error('[record] no camera:', error)
        if (current) setPhase('no-camera')
      })
    return () => {
      current = false
      // Stopping the recorder hands over the video (see record).
      if (recorder.current?.state === 'recording') recorder.current.stop()
      stream.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  useEffect(() => {
    if (phase === 'ready') action.current?.focus()
    if (phase !== 'recording') return
    const started = Date.now()
    const timer = setInterval(() => setSeconds((Date.now() - started) / 1000), 250)
    return () => clearInterval(timer)
  }, [phase])

  const save = useCallback(async () => {
    if (!video.current) return
    setPhase('saving')
    try {
      await onSaveRef.current(video.current)
      onCloseRef.current()
    } catch (error) {
      console.error('[record] save failed:', error)
      setPhase('save-failed')
    }
  }, [])

  function record(): void {
    if (!stream.current) return
    const mimeType = FORMATS.find((format) => MediaRecorder.isTypeSupported(format))
    const rec = new MediaRecorder(stream.current, { mimeType, videoBitsPerSecond: 2_500_000 })
    const chunks: Blob[] = []
    rec.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data)
    }
    // Also runs when the camera is unplugged: what was recorded is kept.
    rec.onstop = () => {
      stream.current?.getTracks().forEach((track) => track.stop())
      if (discarded.current) return
      const type = rec.mimeType.split(';')[0]
      video.current = new File(chunks, type === 'video/mp4' ? 'recording.mp4' : 'recording.webm', { type })
      void save()
    }
    recorder.current = rec
    rec.start(1000)
    setPhase('recording')
  }

  async function cancel(): Promise<void> {
    if (phase === 'saving') return
    if (phase === 'recording' || phase === 'save-failed') {
      const sure = await window.api.confirm({
        message: 'Discard this recording?',
        detail: 'The video is not saved yet.',
        confirmLabel: 'Discard'
      })
      // The recording may have ended and saved while the question was open.
      if (!sure || (phase === 'recording' && recorder.current?.state !== 'recording')) return
    }
    discarded.current = true
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-black/[0.06] pt-[52px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.preventDefault()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-sheet-title"
        className="sheet h-fit w-[560px] p-5"
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') {
            e.preventDefault()
            void cancel()
          }
        }}
      >
        <h2 id="record-sheet-title" className="text-[13px] font-bold">
          Record Video
        </h2>
        <div className="mt-3 flex aspect-video items-center justify-center overflow-hidden rounded-md bg-black">
          {phase === 'no-camera' ? (
            <p className="px-10 text-center text-[12px] text-white/80">
              Archive cannot use the camera and microphone. Allow both in System Settings → Privacy &amp; Security,
              then open this again.
            </p>
          ) : (
            // Mirrored, as people expect to see themselves; the video is not.
            <video ref={preview} autoPlay muted playsInline className="h-full w-full -scale-x-100 object-cover" />
          )}
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <p className="mr-auto text-[12px] tabular-nums text-label-2" role={phase === 'save-failed' ? 'alert' : undefined}>
            {phase === 'recording' && (
              <>
                <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-red" aria-hidden />
                {formatDuration(Math.floor(seconds))}
              </>
            )}
            {phase === 'saving' && 'Saving…'}
            {phase === 'save-failed' && 'The video could not be saved.'}
          </p>
          <button type="button" className="push-button" onClick={() => void cancel()} disabled={phase === 'saving'}>
            Cancel
          </button>
          {phase !== 'no-camera' && (
            <button
              ref={action}
              type="button"
              className="push-button is-default"
              disabled={phase === 'starting' || phase === 'saving'}
              onClick={() => {
                if (phase === 'ready') record()
                else if (phase === 'recording') recorder.current?.stop()
                else if (phase === 'save-failed') void save()
              }}
            >
              {phase === 'recording' ? 'Done' : phase === 'save-failed' ? 'Try Again' : 'Record'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
