// G00 附件。先上传拿到 id，保存单据时把 id 交给后端。
import { postForm } from './request'

export function uploadFile(file, bizType, takenAt) {
  const form = new FormData()
  form.append('file', file)
  form.append('bizType', bizType)
  if (takenAt) form.append('takenAt', takenAt)
  return postForm('/files', form)
}
