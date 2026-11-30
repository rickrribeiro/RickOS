import { t } from '../../../i18n'

/**
 * Reduz a imagem escolhida no navegador (canvas) antes de enviar: capa com no máximo 600×900,
 * em JPEG. Mantém o arquivo pequeno no servidor e funciona igual no Electron e na web.
 * O servidor valida de novo (formato pelo conteúdo, tamanho, resolução).
 */
const MAX_L = 600
const MAX_A = 900

export async function prepararCapa(arquivo: File): Promise<string> {
  const url = URL.createObjectURL(arquivo)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error(t('ent.capa.erroLeitura')))
      el.src = url
    })
    const escala = Math.min(1, MAX_L / img.naturalWidth, MAX_A / img.naturalHeight)
    const w = Math.max(1, Math.round(img.naturalWidth * escala))
    const h = Math.max(1, Math.round(img.naturalHeight * escala))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error(t('ent.capa.erroLeitura'))
    ctx.drawImage(img, 0, 0, w, h)
    return canvas.toDataURL('image/jpeg', 0.86).replace(/^data:[^,]*,/, '')
  } finally {
    URL.revokeObjectURL(url)
  }
}
