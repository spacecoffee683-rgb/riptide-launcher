import { useCallback, useEffect, useRef, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'

export interface BootMedia {
  path: string
  kind: 'image' | 'video'
  seconds: number
}

/** 自定义启动界面：全屏展示用户选择的图片或视频，ESC / 点击任意处跳过 */
export function BootScreen({ media, onDone }: { media: BootMedia; onDone: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [muted, setMuted] = useState(false)
  const [progress, setProgress] = useState(0)
  const doneRef = useRef(false)
  const src = `tide-media://local/${encodeURIComponent(media.path)}`

  const finish = useCallback(() => {
    if (doneRef.current) return
    doneRef.current = true
    setLeaving(true)
    window.setTimeout(onDone, 300)
  }, [onDone])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      finish()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [finish])

  useEffect(() => {
    if (media.kind !== 'image') return
    const total = Math.max(1, media.seconds) * 1000
    const started = performance.now()
    const timer = window.setInterval(() => {
      const ratio = Math.min(1, (performance.now() - started) / total)
      setProgress(ratio)
      if (ratio >= 1) finish()
    }, 100)
    return () => window.clearInterval(timer)
  }, [media.kind, media.seconds, finish])

  useEffect(() => {
    if (media.kind !== 'video') return
    const video = videoRef.current
    if (!video) return
    video.volume = 0.85
    void video.play().catch(() => {
      // 自动播放被拦截时静音重试；仍失败则直接进入主界面
      video.muted = true
      setMuted(true)
      void video.play().catch(() => finish())
    })
  }, [media.kind, finish])

  return (
    <div className={`boot-screen ${leaving ? 'leaving' : ''}`} role="presentation" onClick={finish}>
      {media.kind === 'video' ? (
        <video
          ref={videoRef}
          className="boot-screen-el"
          src={src}
          autoPlay
          playsInline
          muted={muted}
          onEnded={finish}
          onError={finish}
          onTimeUpdate={(event) => {
            const video = event.currentTarget
            if (video.duration > 0) setProgress(Math.min(1, video.currentTime / video.duration))
          }}
        />
      ) : (
        <img className="boot-screen-el" src={src} alt="" onError={finish} />
      )}
      <div className="boot-screen-shade" />
      <div className="boot-screen-progress">
        <span style={{ transform: `scaleX(${progress})` }} />
      </div>
      <div className="boot-screen-hint">点击任意处或按 ESC 跳过</div>
      <div className="boot-screen-actions" onClick={(event) => event.stopPropagation()}>
        {media.kind === 'video' && (
          <button
            className="boot-screen-btn"
            type="button"
            title={muted ? '开启声音' : '静音'}
            onClick={() => {
              const video = videoRef.current
              const next = !muted
              setMuted(next)
              if (video) video.muted = next
            }}
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
        )}
        <button className="boot-screen-btn skip" type="button" onClick={finish}>
          跳过 <kbd>ESC</kbd>
        </button>
      </div>
    </div>
  )
}
