import { t } from '../../../i18n'

/**
 * Sugestões iniciais GENÉRICAS (ADR-L12): nada é gravado sozinho. Categorias só são criadas quando o usuário
 * escolhe em "Criar categorias sugeridas"; tags aparecem no seletor como opção "Criar …".
 * Nomes vêm do idioma da interface (viram dado do usuário ao serem criados).
 */
export function sugestoesIniciaisDeTags(): string[] {
  return t('links.sugestoes.tags').split('|').map((s) => s.trim()).filter(Boolean)
}

export interface CategoriaSugerida {
  name: string
  icon: string
  color: string
}

const VISUAL: Array<[string, string]> = [
  ['💼', '#2563eb'], ['🛠️', '#7c3aed'], ['📚', '#0891b2'], ['🚀', '#ea580c'], ['💰', '#16a34a'],
  ['✈️', '#0284c7'], ['🩺', '#dc2626'], ['🎬', '#db2777'], ['🏡', '#ca8a04'], ['💻', '#4f46e5']
]

export function categoriasSugeridas(): CategoriaSugerida[] {
  return t('links.sugestoes.categorias')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name, i) => ({ name, icon: VISUAL[i % VISUAL.length][0], color: VISUAL[i % VISUAL.length][1] }))
}
