import { carregarIdioma } from './i18n'
import { emSegundoPlano } from './utils/segundoPlano'

/**
 * Entrada do front. O dicionário do idioma escolhido (en/es; o pt-BR já vem junto, é a referência e o fallback)
 * chega ANTES do app, porque `t()` é chamado em constantes de módulo. Assim o primeiro carregamento só baixa o
 * idioma em uso, não os três.
 */
emSegundoPlano(carregarIdioma().then(() => import('./iniciar')))
