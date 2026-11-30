/* BoxScore — dados legais e de contato (Beta 7.9.2).
 * ÚNICO lugar para editar: as páginas de Privacidade, Termos e Excluir conta e o formulário "Fale conosco" do app leem daqui.
 * Preencha os campos marcados com [ ] antes de publicar nas lojas.
 */
window.BX_LEGAL = {
  app: 'i9Open',                                // nome do app (8.20: era BoxScore)
  controller: '[NOME COMPLETO OU RAZÃO SOCIAL]', // quem responde pelos dados (pessoa física ou empresa)
  docId: '[CPF OU CNPJ]',                       // opcional para pessoa física; obrigatório para empresa
  city: '[CIDADE/UF]',                          // cidade/estado do responsável (foro)
  email: '',                                    // e-mail oficial; vazio = só o formulário do app (mensagens ficam no Firestore, coleção "contact")
  updated: '30 de novembro de 2026',            // data por extenso (usada se updatedISO estiver vazio)
  updatedISO: '2026-11-30',                     // data da versão (AAAA-MM-DD); cada idioma mostra no seu formato
  version: '1.3',                               // 7.88: mudou → o app pede o aceite de novo (8.39: 1.2, localização opcional; 8.42: 1.3, exercício do relógio no Health Connect)
  minAgeNetwork: 18,                            // idade mínima para a Comunidade (recursos sociais)
  iosPush: false,                               // 8.33: notificações no iPhone. Ligar (true) com a conta paga da Apple, a chave APNs no
                                                //       Firebase e a permissão Push Notifications no Xcode (ver LEIA-ME do app)
  appleLogin: false,                            // 8.31: botão "Entrar com a Apple" no app do iPhone. Ligar (true) só depois da conta paga
                                                //       da Apple e do provedor Apple ativado no Firebase (ver LEIA-ME do app)
  deleteDays: 30                                // 7.88: prazo para desistir da exclusão (depois, o servidor apaga tudo)
};
