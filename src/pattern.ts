import { patternSide, patternText } from './model'

// Reads an image as one cell of grey levels. The middle square is used, on a white background.
export async function readPattern(file: File): Promise<string> {
  if (file.size > 32 * 1024 * 1024) throw Error('size')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error('image')
  })
  try {
    const side = Math.min(bitmap.width, bitmap.height)
    const ctx = new OffscreenCanvas(patternSide, patternSide).getContext('2d', { colorSpace: 'srgb' })
    if (!ctx) throw Error('render')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, patternSide, patternSide)
    ctx.imageSmoothingQuality = 'high'
    const [x, y] = [(bitmap.width - side) / 2, (bitmap.height - side) / 2]
    ctx.drawImage(bitmap, x, y, side, side, 0, 0, patternSide, patternSide)
    const { data } = ctx.getImageData(0, 0, patternSide, patternSide)
    const grey = Uint8Array.from({ length: patternSide ** 2 }, (_, i) =>
      Math.round(0.2126 * data[4 * i] + 0.7152 * data[4 * i + 1] + 0.0722 * data[4 * i + 2]),
    )
    if (Math.max(...grey) - Math.min(...grey) < 32) throw Error('flat')
    return patternText(grey)
  } finally {
    bitmap.close()
  }
}
