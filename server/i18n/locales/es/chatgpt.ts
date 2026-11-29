import type { ServerMessages } from '../pt-BR'

type K = Extract<keyof ServerMessages, `chatgpt.${string}`>

export const chatgpt: Record<K, string> = {
  'chatgpt.erroDiscovery': "No se pudo leer la configuración de inicio de sesión de OpenAI (HTTP {status}).",
  'chatgpt.idTokenInvalido': "El token de identidad no pasó la validación ({motivo}). No se guardó nada.",
  'chatgpt.erroToken': "OpenAI rechazó el intercambio de token ({codigo}).",
  'chatgpt.conexaoExpirou': "La conexión con ChatGPT expiró sin respuesta del navegador. Inténtalo de nuevo.",
  'chatgpt.paginaOkTitulo': "Cuenta de ChatGPT conectada a rickOS",
  'chatgpt.paginaOkTexto': "Puedes cerrar esta pestaña y volver a rickOS.",
  'chatgpt.paginaErroTitulo': "No se pudo conectar",
  'chatgpt.callbackInesperado': "Retorno de inicio de sesión inesperado (sin conexión pendiente o estado distinto). No se cambió nada.",
  'chatgpt.acessoNegado': "La autorización fue denegada o cancelada ({erro}).",
  'chatgpt.semCodigo': "El retorno del inicio de sesión no trajo el código de autorización.",
  'chatgpt.clienteDiferente': "El retorno trajo otro client_id; rechazado por seguridad.",
  'chatgpt.registroIncompleto': "El registro de la app no se completó (no llegó el client_id emitido). Intenta conectar de nuevo.",
  'chatgpt.contaDiferente': "Esta instalación está registrada para otra cuenta de ChatGPT.",
  'chatgpt.semEscopoPlano': "No se autorizó el uso del plan de ChatGPT (falta el alcance chatgpt.tokens.use.direct). Conecta de nuevo y acepta el uso del plan.",
  'chatgpt.naoConectado': "Conecta tu cuenta de ChatGPT en Configuración → Integraciones.",
  'chatgpt.reconectar': "La sesión de ChatGPT ya no se puede renovar. Conecta de nuevo.",
  'chatgpt.erroModelos': "No se pudieron listar los modelos de la cuenta (HTTP {status}).",
  'chatgpt.revogacaoNaoConfirmada': "Los tokens se borraron de este equipo, pero la revocación en OpenAI no se confirmó. Si quieres, desconecta la app en ChatGPT → Configuración.",
  'chatgpt.escolhaModelo': "Elige un modelo de tu cuenta de ChatGPT.",
  'chatgpt.erro.naoElegivel': "El uso del plan no está disponible para esta cuenta o workspace.",
  'chatgpt.erro.limite': "Se alcanzó el límite de uso del plan de ChatGPT. Mira chatgpt.com/settings/usage.",
  'chatgpt.erro.indisponivel': "El uso del plan no está disponible temporalmente. Inténtalo más tarde.",
  'chatgpt.erro.naoSuportado': "Recurso no soportado en esta ruta (mira el param).",
  'chatgpt.erro.rota': "Ruta no soportada para el uso del plan.",
  'chatgpt.erro.credencial': "OpenAI no aceptó la credencial de esta cuenta.",
  'chatgpt.erro.escopo': "Configuración de cliente o permiso inválida para el uso del plan.",
  'chatgpt.erro.generico': "La Responses API rechazó la llamada (HTTP {status}).",
  'chatgpt.erro.incompleta': "La respuesta llegó incompleta ({motivo}).",
  'chatgpt.erro.interrompida': "El stream terminó sin response.completed (respuesta interrumpida).",
  'chatgpt.erro.cancelada': "Ejecución cancelada.",
  'chatgpt.erro.tempo': "Sin respuesta en {s} s.",
  'chatgpt.semCofre': "No hay un almacén seguro del sistema (Keychain/Secret Service) para proteger las credenciales de ChatGPT. Conexión rechazada.",
  'chatgpt.formatoAntigo': "Las credenciales de ChatGPT están en el formato antiguo (clave en la misma carpeta de los datos). Desconecta y vuelve a conectar; no se migró nada automáticamente."
}
