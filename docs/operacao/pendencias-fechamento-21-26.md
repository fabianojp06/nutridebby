# Pendências do fechamento dos Planos 21 e 26 (T12)

Registro de 08/12/2026, branch `plano-21-26-fechamento`. O fechamento entregou só documentação e testes de documentação
(sem mexer em `src/` além dos guias da Central de Ajuda, sem migration). O que a T12 pedia e **exige código, migration, conector
externo ou decisão de outra pessoa** está aqui, com o que e por quê. Nada abaixo foi feito.

## Exige código ou migration

| # | Plano | O que | Por que não foi feito | Quem decide |
|---|---|---|---|---|
| 1 | 26 | **Marcador de quem criou a consulta** para os lembretes de 24 h e 2 h de consulta online criada pela recepção não levarem o link da sala ao e-mail digitado por ela (R-500). Coluna nova em `appointments` (*expand*), lembrete e o worker lendo-a; ou conferência do e-mail pela nutricionista antes do primeiro envio | Exige migration (regra 3 do `CLAUDE.md` do servidor: pedir confirmação) e revisão do `revisor-rls`; risco aceito e documentado em `docs/operacao/recepcao.md` | Dono |
| 2 | 21 | **Ligar fórmulas, atividades, fator de injúria, protocolos e ferramentas** hoje `validada: false`, um PR de uma linha cada, com o exemplo do artigo em `formulas-portao.test.ts` | Falta a conferência da Debby (P-08); ligar sem ela quebraria o portão AF-D34. **13/12/2026:** a clínica deu a conferência clínica. **Composição ligada (em produção):** Guedes, Durnin, Faulkner, Weltman, IMC, Lipschitz, RCQ, faixa de peso, Mosteller; pendentes por coeficiente divergente ou sem fonte conferida: Petroski, fracionamento, Chumlea, ganho gestacional (manual 4.7.2). **Gasto ligado no branch `ligar-formulas-gasto`:** FAO/OMS/UNU 2001, Katch-McArdle, Tinsley, 13 atividades e o teto. **Seguem abertos:** Henry e Rees (aguarda conferência da fonte: coeficientes F 30-59 e faixas etárias não confirmados), Schofield com peso e altura, fator de injúria (faixas de Long) e regra de bolso (sem fonte verificável) | Debby |
| 3 | 21 | **Ligar o EER** (IOM 2005 e NASEM 2023) | Dependia da P-08 e do PR 3 estável em produção (R-338). **13/12/2026:** P-08 dada e PR 3 em produção desde 06/12/2026; ligado no mesmo branch do gasto, com coeficientes conferidos | Debby e dono |
| 4 | 21 | **Seletor da avaliação da MLG** no gasto (hoje a mais recente com %G); equações próprias para IMC de 25 ou mais; EER/NASEM (2023) na gestação; dobras cruas da gestante | Mudam regra de negócio e, em parte, CHECK do banco (*expand*) | Dono e Debby |
| 5 | 21 | **p95 de 800 ms (RNF-331)** na pilha de carga `test/carga` | Só roda no runner de carga, que está ocupado; o Vitest só conta consultas (AF-D75) | Dono |
| 6 | 26 | **Tabela de textos do Plano 26 no fim da spec de histórias do MVP** (`2026-09-27-nutridebby-mvp-historias.md`, RN-519) | O arquivo é o resumo das 46 histórias do MVP e não tem tabela de plano nenhum; criar um padrão novo ali é decisão de documentação, e os textos já estão na spec do 26 (§6.2) | Orquestradora |
| 7 | 26 | **Frases "Plano 26" das regras 1, 2 e 8 do `CLAUDE.md`** do nutridebby | O pedido manda não editar o `CLAUDE.md` neste fechamento | Orquestradora |
| 8 | 26 | **Escopo do README do manual técnico** (M9 da revisão do PR 2) | Precisa do `guardiao-manual` revisando o índice inteiro; só o glossário e o fechamento foram feitos | `guardiao-manual` |

## Exige conector, publicação ou outra pessoa

| # | Plano | O que | Por que não foi feito |
|---|---|---|---|
| 9 | 21 e 26 | **Publicar o manual do usuário** (Docs `XgD7ujxhUajihUXa4Qf7yc`) e a **Central de Ajuda** (artefato `VCtjNoh3xPxTBsE9Y16Ld6`) | O fechamento não publica nada: os textos estão em `docs/manual-usuario/2026-12-08-proposta-plano-21.md` e `…-plano-26.md`; falta capturar telas no banco de dev e o OK do dono |
| 10 | 21 e 26 | **Pacotes do advogado (E-09) e do CRN-3**: Plano 21 itens 2 a 6 e CRN-P21-1 a 3; Plano 26 P-R1 a P-R5 e o termo `sigilo-equipe-1.0` | São da orquestradora, que junta o rascunho único da consulta |
| 11 | 26 | **Conferência em produção da recepção** (conta de teste, convite real, primeiro acesso, desativação) | O passo a passo está em `docs/operacao/recepcao.md`; executar é do dono (produção) |
| 12 | 26 | **CS-484:** duas semanas com uma recepcionista da Debby | Combinar com a Debby; registrar no runbook |
| 13 | 26 | **Nome completo e CRN-4 da Debby** em Configurações > Perfil e marca | Valem só para o carimbo das mensagens (CH-D56); a Debby preenche. Não são pré-requisito da recepção |
| 14 | 26 | **DPA aceito** no consultório da Debby | Pré-condição da recepção; conferir antes de convidar (`/painel/contrato-pendente` se faltar) |

## Divergências e dúvidas para o dono

- **"VENTA" (energia para o objetivo) dormente?** O pedido do fechamento tratava a energia para o objetivo como dormente. No
  código ela aparece (menos no EER); só atividades, teto do fator, fator de injúria e regra de bolso dependem de lista
  validada. Registrado assim em `docs/superpowers/specs/2026-11-17-nutridebby-21-avaliacao-fisica-design.md` §21.2 e no guia. Se
  a intenção era esconder também o objetivo, é mudança de código.
- **Guia `seguranca` (nutricionista) não subiu de versão**, ao contrário do que o item da T12 do Plano 26 listava: a RE-D20 e a
  RE-D42 fixaram o guia dela na v1, sem citar a recepção (teste em `conteudo.test.ts`), e a recepção tem o `recepcao-seguranca`.
- **Spec e plano do Plano 21** não estavam na `main` (só no branch local `plano-21-avaliacao-fisica`, não enviado); foram trazidos
  para este branch com as emendas E-9 e E-10, como o 21B fez (`badb8490`). O worktree `../nutridebby-21` ainda os tem.
