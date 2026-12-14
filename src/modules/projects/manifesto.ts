import { definirModuloFront } from '../../modulos/tipos'
import { criarCyclesApi, criarDelegationsApi, criarGitApi, criarGithubApi, criarMilestonesApi, criarProjectNotesApi, criarProjectsApi } from './api'

/** Projetos no front: os clientes `window.api.*` do domínio (páginas ainda no registro legado de App.tsx). */
export const manifesto = definirModuloFront({
  id: 'projetos',
  paginas: [],
  apis: [
    { nome: 'projects', criar: criarProjectsApi },
    { nome: 'milestones', criar: criarMilestonesApi },
    { nome: 'cycles', criar: criarCyclesApi },
    { nome: 'delegations', criar: criarDelegationsApi },
    { nome: 'projectNotes', criar: criarProjectNotesApi },
    { nome: 'github', criar: criarGithubApi },
    { nome: 'git', criar: criarGitApi }
  ]
})
