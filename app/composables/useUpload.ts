type UploadResult = { url: string; key: string; width?: number; height?: number }

/**
 * 文件 POST 到 /api/admin/upload，服务端转发到 OSS。
 * 图片尺寸在浏览器侧读出来一起带上，服务端就不用装 sharp。
 */
export function useUpload() {
  const uploading = ref(false)

  async function upload(file: File): Promise<UploadResult> {
    uploading.value = true
    try {
      const form = new FormData()
      form.append('file', file)

      if (file.type.startsWith('image/')) {
        const dims = await imageSize(file)
        if (dims) {
          form.append('width', String(dims.width))
          form.append('height', String(dims.height))
        }
      }

      return await $fetch<UploadResult>('/api/admin/upload', {
        method: 'POST',
        body: form,
      })
    } finally {
      uploading.value = false
    }
  }

  return { upload, uploading }
}

function imageSize(file: File): Promise<{ width: number; height: number } | undefined> {
  return new Promise((resolve) => {
    const img = new Image()
    const objectUrl = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      resolve({ width: img.naturalWidth, height: img.naturalHeight })
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(undefined)
    }
    img.src = objectUrl
  })
}
