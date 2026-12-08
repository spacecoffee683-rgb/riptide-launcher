import { useEffect, useRef } from 'react'

/** 用 canvas 从皮肤 PNG 中裁出头部正面（含帽子层） */
export function SkinHead({ dataUrl, size = 36 }: { dataUrl: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const image = new Image()
    image.onload = () => {
      ctx.imageSmoothingEnabled = false
      ctx.clearRect(0, 0, size, size)
      try {
        ctx.drawImage(image, 8, 8, 8, 8, 0, 0, size, size)
        ctx.drawImage(image, 40, 8, 8, 8, 0, 0, size, size)
      } catch {
        /* 旧版皮肤格式忽略帽子层 */
      }
    }
    image.src = dataUrl
  }, [dataUrl, size])

  return <canvas ref={ref} width={size} height={size} style={{ width: '100%', height: '100%', imageRendering: 'pixelated' }} />
}
