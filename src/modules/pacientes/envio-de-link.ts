/**
 * Plano 26 (RE-D37, RE-D60, §6.2): todo envio de link ao `patients.email` iniciado pela nutricionista mostra o e-mail antes
 * de confirmar — o convite do app, a assinatura com entrega por link, "Reenviar link por e-mail" e "Enviar pedido de
 * autorização por e-mail". A recepção cadastra o e-mail (e o corrige pela nutricionista, RN-508): a conferência por quem
 * envia fecha o risco de o link ir a um endereço digitado errado ou de outra pessoa. Sem dependência de servidor: as
 * telas de cliente também importam.
 */
export const MSG_ENVIO_DE_LINK = {
  convite: (email: string) => `O convite vai para ${email}. Confira o e-mail antes de enviar.`,
  link: (email: string) => `O link vai para ${email}. Confira o e-mail antes de enviar.`,
} as const;
