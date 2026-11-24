---
name: formularios-p29-t7-linha-e-pdf
description: Revisão da T7 do Plano 29 (Formulários para imprimir) — sem Critical/Important; padrões que valem ver de novo em tela de linha com polling e PDF impresso
metadata:
  type: feedback
---
T7 do Plano 29 (24/11/2026, commits 9e39ba54 + 73f74ef3): só Minors. Padrões a conferir em tela parecida (linha de lista + job + polling):
1. Botão que some ao clicar dentro de região viva (`AtualizarFormulario`: "Atualizar" faz `setDemora(false)`) joga o foco no `<body>`; o certo é focar o `li` (âncora) ou o status.
2. Estado de falha (`falhou`, `sem_cota`) no mesmo `text-suave` do "PDF pronto." — sem sinal visual além do texto.
3. Texto do PDF na margem física: `top: 14` pt (≈5 mm) fica na zona não imprimível de muita impressora; o rodapé está a ~25 pt da borda. Texto de impressão fixo precisa de ≥ 20 pt.
4. Spec com texto trocado em tabela (RN-625) mas cenário Gherkin (US-603) com o texto velho: duas fontes divergentes — conferir `grep` do texto antigo na spec toda.
5. Link "Imprimir/Exportar" acima de editor com campos: sai sem salvar e o PDF sai do modelo salvo, não do editado.
6. `FocoNaAncora key={envio}` depois de server action com redirect `?envio=N#âncora`: a análise do código diz que funciona (insertion effect do histórico roda antes do passivo), mas sem asserção E2E de `toBeFocused()` no caminho "Gerar PDF".
**Why:** a tela seguiu bem os moldes (role=status sempre montado, aria-label com a ação visível como prefixo, guia antes de `configuracoes`, versões subidas, tokens só).
**How to apply:** ver [[polling-com-teto]] (aqui o teto de 60 s tem saída: texto + "Atualizar", por spec) e [[voltar-e-foco-no-botao-trocado]].
