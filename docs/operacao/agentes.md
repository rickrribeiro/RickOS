# Proteção dos dados reais contra agentes

Agentes de código (Claude Code, Codex e similares) trabalham neste repositório e rodam com o seu usuário do
macOS. Por padrão, tudo o que você lê eles também leem. A proteção tem várias camadas. Nenhuma delas resolve
sozinha; as primeiras são as mais fortes.

| Camada | Protege contra | Não protege contra |
|---|---|---|
| 1. Usuário do macOS separado para o Stable | leitura e escrita por qualquer processo seu, agentes incluídos | você mesmo com `sudo` |
| 2. Sandbox do agente | comandos do agente que saem do projeto | o agente pedir permissão e você aprovar |
| 3. Regras de negação do agente | uso das ferramentas de arquivo do agente | um comando de shell que contorne a regra, sem sandbox |
| 4. Barreiras do próprio rickOS | dev/teste abrindo dados reais, dois escritores, migração sem autorização | um processo que leia o arquivo diretamente |
| 5. Permissões 700/600 | outros usuários da máquina | processos do seu usuário |
| 6. Instruções (`CLAUDE.md` = `AGENTS.md`) | descuido de um agente que segue as instruções | agente que não as segue |

## 1. Usuário separado (recomendado para o Stable)

Esta é a única camada que impede, de fato, que um processo do seu usuário leia os dados.

1. Crie um usuário padrão sem login gráfico, por exemplo `rickos`, em Ajustes do Sistema → Usuários. Ou, pelo
   terminal, `sudo sysadminctl -addUser rickos -password -`.
2. Mova a instalação Stable e a pasta de dados para esse usuário:
   `sudo chown -R rickos:staff <instalação> <dados>` e `chmod 700 <dados>`.
3. Rode o servidor Stable como esse usuário, com um LaunchDaemon (`UserName rickos`) ou `sudo -u rickos`.
   O desktop e o celular continuam acessando pela porta HTTP e pela chave de acesso.
4. Os agentes continuam rodando com o seu usuário e não conseguem ler `<dados>`.

Custo:

* o backup e a recuperação precisam rodar como `rickos`;
* a senha do backup vai para o Keychain **desse** usuário (ou para um arquivo 600 dele);
* integrações que leem arquivos do seu usuário (repositórios de projetos, sessões do Claude) precisam de acesso
  explícito.

Sem essa camada, as demais reduzem o risco, mas não o eliminam.

## 2. Sandbox do agente

* **Claude Code:** ative o sandbox de comandos (`/sandbox`, ou `"sandbox": { "enabled": true }` nas
  configurações do usuário). Com ele, os comandos de shell herdam as restrições de arquivo das regras de
  negação abaixo. Confira o nome exato das chaves na documentação da sua versão.
* **Codex:** use `sandbox_mode = "workspace-write"`. Ele impede escrita fora do projeto, mas **não** impede
  leitura. Para leitura, só as camadas 1 e 3.

## 3. Regras de negação (sem mexer em nada global automaticamente)

Sugestão para as configurações **do usuário** do Claude Code (`~/.claude/settings.json`). Aplique você mesmo e
ajuste os caminhos:

```json
{
  "permissions": {
    "deny": [
      "Read(~/Library/Application Support/time-tracker/**)",
      "Edit(~/Library/Application Support/time-tracker/**)",
      "Read(~/Library/Application Support/rickOS Desktop/**)",
      "Edit(~/Library/Application Support/rickOS Desktop/**)",
      "Read(<pasta de dados do Stable>/**)",
      "Edit(<pasta de dados do Stable>/**)",
      "Read(<repositório do backup>/**)",
      "Edit(<instalação do Stable>/**)",
      "Bash(security find-generic-password:*)",
      "Bash(restic:*)",
      "Bash(sqlite3:*)"
    ]
  }
}
```

Sem sandbox, `Read(...)` bloqueia a ferramenta de leitura, mas não um `cat` pela shell. Por isso a camada 2
importa.

## 4. Barreiras do rickOS (já ativas, ver `stable.md`)

* Development e testes recusam a pasta legada real, pastas marcadas como Stable, pastas que as contêm e pastas
  não vazias sem marcador. Os testes recusam ainda qualquer pasta fora do diretório temporário.
* Há uma trava de escritor único por banco.
* Uma migração no Stable só acontece com `RICKOS_AUTORIZAR_MIGRACAO=v<de>-v<para>`.
* O Stable só roda um artefato de release, nunca o checkout.
* Operações destrutivas (importar, restaurar, apagar dados importados, backup manual) só são aceitas a partir do
  próprio computador.

## 5. Permissões de arquivo

Ao abrir o banco, o rickOS aperta as permissões da pasta de dados (`server/permissoes.ts`). Ele só restringe,
nunca afrouxa, e não segue links:

* a pasta de dados fica 700;
* `timetracker.db`, `secret.key`, `access.key`, `sessions.json`, as cópias `pre-*.db` e o marcador ficam 600;
* `snapshots/`, `hooks/`, `logs/`, `backup/`, `chatgpt/` e `substituicao/` ficam 700, com arquivos 600.

## 6. Instruções para agentes

`CLAUDE.md` é a fonte única, e `AGENTS.md` é um link para ele. As regras que valem para qualquer agente:

* Nunca abrir, consultar, copiar ou migrar o banco real, nem cópias dele. Usar sempre
  `RICKOS_ENV=development`, cuja pasta padrão é `.rickos-dev/dados`, ou uma pasta temporária.
* Nunca subir, reiniciar ou substituir a instância Stable.
* Nunca acessar o repositório nem a senha do backup.
* Nunca automatizar o navegador real nem abrir o Electron com o perfil real.
