/** Abre um link fora do app pela API pública da plataforma (`window.api.app.openExternal`), não pelo hub `createApi`. */
export function abrirFora(url: string): void {
  void window.api.app.openExternal(url)
}
