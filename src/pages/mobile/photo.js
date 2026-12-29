const MAX_SIDE = 1600

/** 缩到最长边 1600 像素再存，传得快，也去掉照片里的定位信息 */
export async function shrink(file) {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  const pen = canvas.getContext('2d')
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85))
  if (!blob) throw new Error('照片处理不了')
  return { blob, name: file.name.replace(/\.\w+$/, '') + '.jpg', takenAt: new Date(file.lastModified).toISOString() }
}
