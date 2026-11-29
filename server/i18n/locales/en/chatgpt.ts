import type { ServerMessages } from '../pt-BR'

type K = Extract<keyof ServerMessages, `chatgpt.${string}`>

export const chatgpt: Record<K, string> = {
  'chatgpt.erroDiscovery': "Could not read the OpenAI sign-in configuration (HTTP {status}).",
  'chatgpt.idTokenInvalido': "The identity token failed validation ({motivo}). Nothing was saved.",
  'chatgpt.erroToken': "OpenAI refused the token exchange ({codigo}).",
  'chatgpt.conexaoExpirou': "The ChatGPT connection timed out with no browser response. Try again.",
  'chatgpt.paginaOkTitulo': "ChatGPT account connected to rickOS",
  'chatgpt.paginaOkTexto': "You can close this tab and go back to rickOS.",
  'chatgpt.paginaErroTitulo': "Could not connect",
  'chatgpt.callbackInesperado': "Unexpected sign-in return (no pending connection or mismatched state). Nothing changed.",
  'chatgpt.acessoNegado': "Authorization was denied or canceled ({erro}).",
  'chatgpt.semCodigo': "The sign-in return had no authorization code.",
  'chatgpt.clienteDiferente': "The return carried a different client_id; rejected for safety.",
  'chatgpt.registroIncompleto': "App registration did not complete (no issued client_id). Try connecting again.",
  'chatgpt.contaDiferente': "This install is registered to a different ChatGPT account.",
  'chatgpt.semEscopoPlano': "ChatGPT plan usage was not authorized (chatgpt.tokens.use.direct scope missing). Connect again and accept plan usage.",
  'chatgpt.naoConectado': "Connect your ChatGPT account in Settings → Integrations.",
  'chatgpt.reconectar': "The ChatGPT session can no longer be renewed. Connect again.",
  'chatgpt.erroModelos': "Could not list the account models (HTTP {status}).",
  'chatgpt.revogacaoNaoConfirmada': "Tokens were deleted from this computer, but revocation at OpenAI was not confirmed. If you want, disconnect the app in ChatGPT → Settings.",
  'chatgpt.escolhaModelo': "Choose a model from your ChatGPT account.",
  'chatgpt.erro.naoElegivel': "Plan usage is not available for this account or workspace.",
  'chatgpt.erro.limite': "ChatGPT plan usage limit reached. See chatgpt.com/settings/usage.",
  'chatgpt.erro.indisponivel': "Plan usage is temporarily unavailable. Try later.",
  'chatgpt.erro.naoSuportado': "Capability not supported on this route (see param).",
  'chatgpt.erro.rota': "Route not supported for plan usage.",
  'chatgpt.erro.credencial': "OpenAI did not accept this account credential.",
  'chatgpt.erro.escopo': "Invalid client or permission configuration for plan usage.",
  'chatgpt.erro.generico': "The Responses API refused the call (HTTP {status}).",
  'chatgpt.erro.incompleta': "The response came back incomplete ({motivo}).",
  'chatgpt.erro.interrompida': "The stream ended without response.completed (interrupted response).",
  'chatgpt.erro.cancelada': "Run canceled.",
  'chatgpt.erro.tempo': "No response within {s} s.",
  'chatgpt.semCofre': "No system keystore (Keychain/Secret Service) available to protect the ChatGPT credentials. Connection refused.",
  'chatgpt.formatoAntigo': "The ChatGPT credentials are in the old format (key in the same folder as the data). Disconnect and connect again; nothing was migrated automatically."
}
