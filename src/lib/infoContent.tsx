import type { ReactNode } from 'react';

export interface InfoPageContent {
  title: string;
  subtitle: string;
  body: ReactNode;
}

const SectionTitle = ({ children }: { children: ReactNode }) => (
  <h2 className="text-lg font-black text-[#1a1a1a] mt-6 mb-2">{children}</h2>
);
const P = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-[#555] leading-relaxed mb-2">{children}</p>
);
const Li = ({ children }: { children: ReactNode }) => (
  <li className="text-sm text-[#555] leading-relaxed mb-1.5 ml-4 list-disc">{children}</li>
);

export const INFO_PAGES: Record<string, InfoPageContent> = {
  privacidade: {
    title: 'Política de Privacidade',
    subtitle: 'Última atualização: junho de 2026',
    body: (
      <>
        <P>
          O <strong>PaPum</strong> ("nós", "nosso" ou "app") respeita a sua privacidade e está
          comprometido em proteger os dados pessoais dos seus usuários, em conformidade com a
          <strong> Lei Geral de Proteção de Dados (LGPD – Lei nº 13.709/2018)</strong>. Esta política
          explica quais informações coletamos, como as usamos e quais são os seus direitos.
        </P>

        <SectionTitle>1. Quais dados coletamos</SectionTitle>
        <ul>
          <Li><strong>Dados de cadastro:</strong> nome, e-mail e senha (armazenada de forma criptografada).</Li>
          <Li><strong>Dados de entrega:</strong> endereço completo, telefone/WhatsApp.</Li>
          <Li><strong>Dados de pedidos:</strong> itens comprados, valores, observações e histórico de compras.</Li>
          <Li><strong>Dados de pagamento:</strong> processados diretamente pelo Mercado Pago — não armazenamos número de cartão ou dados sensíveis de pagamento em nossos servidores.</Li>
          <Li><strong>Dados de estabelecimentos parceiros:</strong> nome do negócio, categoria, horário de funcionamento, fotos e informações de contato.</Li>
        </ul>

        <SectionTitle>2. Como usamos seus dados</SectionTitle>
        <ul>
          <Li>Processar e entregar seus pedidos aos estabelecimentos parceiros;</Li>
          <Li>Viabilizar a comunicação entre cliente, estabelecimento e entregador;</Li>
          <Li>Processar pagamentos com segurança através do Mercado Pago;</Li>
          <Li>Enviar notificações sobre o status do seu pedido;</Li>
          <Li>Melhorar a experiência de uso do aplicativo: registramos erros do site e em que etapa um pedido parou, sem nome, telefone, e-mail ou endereço, por até 90 dias.</Li>
        </ul>

        <SectionTitle>3. Com quem compartilhamos seus dados</SectionTitle>
        <P>Compartilhamos apenas o necessário, e somente com:</P>
        <ul>
          <Li><strong>Estabelecimentos parceiros</strong> — recebem nome, endereço de entrega, telefone e itens do pedido para realizar a entrega;</Li>
          <Li><strong>Mercado Pago</strong> — processa os pagamentos de forma segura e independente;</Li>
          <Li><strong>Supabase</strong> — nosso provedor de banco de dados e autenticação, responsável pelo armazenamento seguro das informações;</Li>
          <Li><strong>Meta (WhatsApp) e Anthropic</strong> — só quando você conversa pelo WhatsApp com uma loja que usa o nosso atendente virtual. A Meta transporta as mensagens, e a Anthropic fornece a inteligência artificial que prepara as respostas. Guardamos essas conversas e as fotos enviadas nelas por até 90 dias, visíveis para a loja.</Li>
        </ul>
        <P>Nunca vendemos seus dados pessoais a terceiros.</P>

        <SectionTitle>4. Seus direitos (LGPD)</SectionTitle>
        <P>Você pode, a qualquer momento:</P>
        <ul>
          <Li>Acessar, corrigir ou atualizar seus dados pela tela "Meus Dados";</Li>
          <Li>Solicitar a exclusão da sua conta e dos seus dados pessoais;</Li>
          <Li>Solicitar uma cópia dos dados que mantemos sobre você;</Li>
          <Li>Revogar consentimentos dados anteriormente.</Li>
        </ul>
        <P>Para exercer esses direitos, entre em contato pelo e-mail <strong>contatoflorestaja@hotmail.com</strong>.</P>

        <SectionTitle>5. Segurança</SectionTitle>
        <P>
          Adotamos medidas técnicas e administrativas para proteger seus dados contra acessos não
          autorizados, perda, alteração ou divulgação indevida, incluindo criptografia de senhas e
          conexões seguras (HTTPS).
        </P>

        <SectionTitle>6. Alterações nesta política</SectionTitle>
        <P>
          Podemos atualizar esta Política de Privacidade periodicamente. Mudanças significativas
          serão comunicadas dentro do app.
        </P>

        <SectionTitle>7. Contato</SectionTitle>
        <P>
          Dúvidas sobre privacidade e proteção de dados? Fale conosco em
          <strong> contatoflorestaja@hotmail.com</strong>.
        </P>
      </>
    ),
  },

  ajuda: {
    title: 'Central de Ajuda',
    subtitle: 'Tire suas dúvidas sobre o PaPum',
    body: (
      <>
        <SectionTitle>Como faço um pedido?</SectionTitle>
        <P>
          Escolha um estabelecimento na tela inicial, selecione os itens desejados, adicione ao
          carrinho e finalize informando o endereço de entrega e a forma de pagamento.
        </P>

        <SectionTitle>Quais formas de pagamento são aceitas?</SectionTitle>
        <P>
          Aceitamos Pix e cartão de crédito, processados com segurança através do
          Mercado Pago. Algumas lojas também recebem na entrega, em dinheiro ou no cartão pela maquininha: quando
          recebem, a opção aparece no carrinho. No dinheiro, você informa se precisa de troco.
        </P>

        <SectionTitle>Como acompanho meu pedido?</SectionTitle>
        <P>
          Depois de confirmar o pagamento, você pode acompanhar o status do pedido em tempo real na
          seção "Meus Pedidos" — da confirmação até a entrega.
        </P>

        <SectionTitle>Posso cancelar um pedido?</SectionTitle>
        <P>
          Pedidos só podem ser cancelados pelo estabelecimento enquanto estiverem nos status
          "Aguardando" ou "Preparando". Em caso de dúvidas, entre em contato diretamente com o
          estabelecimento pelo telefone informado no perfil dele.
        </P>

        <SectionTitle>Esqueci minha senha, e agora?</SectionTitle>
        <P>
          Na tela de login, utilize a opção de recuperação de senha informando o e-mail cadastrado.
        </P>

        <SectionTitle>Não encontrou o que procurava?</SectionTitle>
        <P>
          Fale com a nossa equipe de suporte pelo e-mail <strong>contatoflorestaja@hotmail.com</strong> ou
          pelo WhatsApp <strong>(87) 99971-0850</strong>. Respondemos em horário comercial, de
          segunda a sábado.
        </P>
      </>
    ),
  },

  suporte: {
    title: 'Fale Conosco',
    subtitle: 'Estamos aqui para ajudar você',
    body: (
      <>
        <P>
          Precisa de ajuda com um pedido, sua conta ou tem alguma sugestão? Nossa equipe de suporte
          está pronta para te atender.
        </P>
        <SectionTitle>Canais de atendimento</SectionTitle>
        <ul>
          <Li><strong>E-mail:</strong> contatoflorestaja@hotmail.com</Li>
          <Li><strong>WhatsApp:</strong> (87) 99971-0850</Li>
          <Li><strong>Horário de atendimento:</strong> Segunda a sábado, das 8h às 18h</Li>
        </ul>
        <SectionTitle>Antes de entrar em contato</SectionTitle>
        <P>
          Para agilizar o seu atendimento, tenha em mãos o número do seu pedido (disponível em
          "Meus Pedidos") e descreva o problema com o máximo de detalhes possível.
        </P>
        <SectionTitle>Problemas com pagamento</SectionTitle>
        <P>
          Questões relacionadas a cobranças e estornos são processadas pelo Mercado Pago. Caso
          tenha algum problema, podemos te ajudar a abrir uma solicitação junto a eles.
        </P>
      </>
    ),
  },

  parcerias: {
    title: 'Parcerias',
    subtitle: 'Cadastre seu estabelecimento no PaPum',
    body: (
      <>
        <P>
          Tem um restaurante, mercado, loja de conveniência ou farmácia na sua cidade? Junte-se
          ao PaPum e alcance ainda mais clientes na sua região!
        </P>
        <SectionTitle>Vantagens de ser parceiro</SectionTitle>
        <ul>
          <Li>Visibilidade para milhares de clientes locais;</Li>
          <Li>Painel completo para gerenciar cardápio, pedidos e horários de funcionamento;</Li>
          <Li>Recebimento de pagamentos de forma segura e automática via Mercado Pago;</Li>
          <Li>Plano simples: mensalidade baixa e uma pequena comissão só sobre os pedidos pagos pelo app — bem menos que os grandes apps de entrega.</Li>
        </ul>
        <SectionTitle>Como se tornar parceiro</SectionTitle>
        <P>
          É simples: crie uma conta como "Estabelecimento" na tela de cadastro do app, preencha as
          informações do seu negócio e comece a publicar seu cardápio. Nossa equipe pode te ajudar
          em todo o processo.
        </P>
        <SectionTitle>Fale com nosso time comercial</SectionTitle>
        <P>
          E-mail: <strong>contatoflorestaja@hotmail.com</strong> · WhatsApp: <strong>(87) 99971-0850</strong>
        </P>
      </>
    ),
  },

  'trabalhe-conosco': {
    title: 'Trabalhe Conosco',
    subtitle: 'Faça parte do time PaPum',
    body: (
      <>
        <P>
          Estamos sempre em busca de pessoas apaixonadas por tecnologia, gastronomia e por levar o
          melhor da cidade até a porta de cada cliente.
        </P>
        <SectionTitle>Oportunidades</SectionTitle>
        <ul>
          <Li><strong>Entregadores parceiros:</strong> tenha flexibilidade de horários e ganhe entregando pela sua cidade;</Li>
          <Li><strong>Atendimento ao cliente:</strong> ajude nossos usuários a terem a melhor experiência possível;</Li>
          <Li><strong>Tecnologia:</strong> times de desenvolvimento, design e produto para evoluir o app continuamente.</Li>
        </ul>
        <SectionTitle>Como se candidatar</SectionTitle>
        <P>
          Envie seu currículo (ou uma breve apresentação, no caso de entregadores) para
          <strong> contatoflorestaja@hotmail.com</strong>, informando a vaga de interesse no
          assunto do e-mail.
        </P>
      </>
    ),
  },

  'politica-assinatura': {
    title: 'Política de uso e assinatura',
    subtitle: 'Como funciona o acesso de estabelecimentos à plataforma PaPum',
    body: (
      <>
        <P>
          Para manter o PaPum no ar — servidores, suporte, melhorias contínuas e
          divulgação para novos clientes — o plano dos estabelecimentos parceiros tem duas
          partes: uma <strong>mensalidade fixa</strong> e uma <strong>comissão sobre os pedidos
          pagos pelo app</strong>. Os valores são os mesmos para todos e aparecem na tela de
          assinatura do painel.
        </P>

        <SectionTitle>Período de teste gratuito (15 dias)</SectionTitle>
        <P>
          Ao cadastrar seu estabelecimento, você ganha automaticamente <strong>15 dias
          grátis</strong> para conhecer a plataforma: cadastre seus produtos, configure
          horários de funcionamento, formas de pagamento e realize vendas reais de teste,
          sem qualquer cobrança nesse período.
        </P>

        <SectionTitle>Como funciona a mensalidade</SectionTitle>
        <ul>
          <Li>Os valores são <strong>iguais para todos os estabelecimentos</strong>, sem planos diferenciados.</Li>
          <Li>Após o período de teste, a continuidade do acesso à plataforma depende do pagamento da mensalidade vigente.</Li>
          <Li>O pagamento é processado/registrado pela administração da plataforma — em caso de dúvidas sobre como pagar, entre em contato pelo WhatsApp <strong>(87) 99971-0850</strong>.</Li>
          <Li>Estabelecimentos com mensalidade em atraso podem ter o acesso suspenso temporariamente até a regularização.</Li>
        </ul>

        <SectionTitle>Como funciona a comissão</SectionTitle>
        <ul>
          <Li>A comissão incide <strong>somente sobre pedidos feitos pelo app</strong>. Pedido de balcão, lançado pela própria loja, não tem comissão.</Li>
          <Li><strong>Pix e cartão:</strong> a comissão é sobre o valor do pedido e é <strong>separada automaticamente pelo Mercado Pago</strong> no momento do pagamento: o restante cai direto na conta Mercado Pago do estabelecimento.</Li>
          <Li><strong>Pedidos pagos na entrega (dinheiro ou cartão na maquininha):</strong> as opções são liberadas pelo PaPum e ligadas pela loja. A comissão é de <strong>5%</strong> sobre cada um desses pedidos entregue, sem contar a taxa de entrega. Ela é somada ao próximo pagamento da mensalidade e aparece separada, pedido por pedido, na tela de assinatura. Pedido cancelado não tem comissão.</Li>
          <Li>Se um pagamento for estornado ou devolvido ao cliente, a comissão daquele pedido também é devolvida.</Li>
          <Li>As taxas do próprio Mercado Pago (Pix e cartão) seguem as condições da conta do estabelecimento e são independentes da comissão.</Li>
          <Li>Alterações nos valores são avisadas com antecedência mínima de 30 dias.</Li>
        </ul>

        <SectionTitle>O que está incluso</SectionTitle>
        <ul>
          <Li>Página própria do seu estabelecimento dentro do app, com cardápio, fotos, horários e formas de contato.</Li>
          <Li>Recebimento de pedidos em tempo real, com pagamento online via Pix ou cartão de crédito.</Li>
          <Li>Link exclusivo da sua loja para compartilhar com seus clientes.</Li>
          <Li>Painel de gestão para controlar produtos, pedidos e disponibilidade.</Li>
        </ul>

        <SectionTitle>Cancelamento</SectionTitle>
        <P>
          Você pode encerrar sua participação na plataforma a qualquer momento, bastando
          entrar em contato pelos canais de suporte. Não há fidelidade ou multa por
          cancelamento.
        </P>

        <P>
          Ao cadastrar seu estabelecimento, você declara estar ciente e de acordo com
          esta política de uso e assinatura.
        </P>
      </>
    ),
  },
  'termo-entregador': {
    title: 'Termo do Entregador',
    subtitle: 'Regras para entregadores parceiros do PaPum · Versão 1 · dezembro de 2026',
    body: (
      <>
        <P>
          Este termo vale entre o <strong>PaPum</strong> (a plataforma) e o <strong>entregador parceiro</strong> que se
          cadastra em drive.papumdelivery.com.br. Ao marcar o aceite, o entregador declara que leu e concorda com tudo abaixo.
        </P>
        <SectionTitle>1. Relação entre as partes</SectionTitle>
        <ul>
          <Li>O entregador é <strong>autônomo e independente</strong>: escolhe quando fica disponível e quais corridas aceita. Não há vínculo de emprego, horário, exclusividade ou meta.</Li>
          <Li>O PaPum apenas conecta lojas que pedem entregador aos entregadores disponíveis perto delas.</Li>
        </ul>
        <SectionTitle>2. Cadastro e aprovação</SectionTitle>
        <ul>
          <Li>Os dados (nome, CPF, telefone, veículo, placa, chave Pix) e as fotos (CNH e selfie) devem ser verdadeiros e do próprio entregador.</Li>
          <Li>O cadastro só é liberado depois da análise do PaPum, que pode recusar, suspender ou bloquear contas com dados falsos, reclamações ou conduta inadequada.</Li>
          <Li>A conta é pessoal: é proibido emprestar o acesso ou repassar corridas a outra pessoa.</Li>
        </ul>
        <SectionTitle>3. Veículo, documentos e trânsito</SectionTitle>
        <ul>
          <Li>O entregador é o único responsável pelo veículo (manutenção, licenciamento, seguro), pela habilitação válida quando exigida e pelo cumprimento das leis de trânsito.</Li>
          <Li>Multas, acidentes e danos causados a terceiros durante as corridas são de responsabilidade do entregador.</Li>
        </ul>
        <SectionTitle>4. Corridas</SectionTitle>
        <ul>
          <Li>A corrida é de quem aceitar primeiro. Ao aceitar, o entregador se compromete a retirar o pedido na loja e entregá-lo ao cliente sem desvios.</Li>
          <Li>Na retirada, o entregador confere os itens e tira a foto do pedido; na entrega, tira a foto da entrega. As fotos servem de comprovante.</Li>
          <Li>O pedido deve ser transportado com cuidado, fechado e sem ser violado. Produtos com restrição (como bebida alcoólica) não podem ser entregues a menores de 18 anos.</Li>
          <Li>Durante a corrida, a localização do entregador é compartilhada com a loja e com o cliente daquele pedido, só para acompanhar a entrega.</Li>
        </ul>
        <SectionTitle>5. Valores e repasse</SectionTitle>
        <ul>
          <Li>O valor de cada corrida aparece antes do aceite e é definido pelo PaPum.</Li>
          <Li>Ao concluir a entrega, o valor entra no saldo do entregador, e o PaPum faz o repasse por Pix na chave cadastrada, na periodicidade informada no app.</Li>
          <Li>Corridas não concluídas, canceladas ou com fraude comprovada não geram valor.</Li>
          <Li>O entregador é responsável pelos próprios tributos e contribuições como autônomo (por exemplo, MEI).</Li>
        </ul>
        <SectionTitle>6. Privacidade</SectionTitle>
        <ul>
          <Li>Os documentos ficam em pasta privada, acessível só ao entregador e à equipe do PaPum, e são usados apenas para verificar o cadastro.</Li>
          <Li>Os dados dos clientes (nome, endereço, telefone) só podem ser usados para fazer a entrega. É proibido guardá-los ou usá-los para outros fins.</Li>
        </ul>
        <SectionTitle>7. Alterações</SectionTitle>
        <P>Este termo pode ser atualizado, com aviso no app. Continuar fazendo corridas depois do aviso significa concordar com a nova versão.</P>
      </>
    ),
  },
  'termo-estabelecimento': {
    title: 'Termo do Estabelecimento',
    subtitle: 'Contrato entre o PaPum e as lojas parceiras · Versão 1 · dezembro de 2026',
    body: (
      <>
        <P>
          Este termo define as regras entre o <strong>PaPum</strong> (a plataforma) e o
          <strong> estabelecimento parceiro</strong> (a loja) que se cadastra para vender pelo app.
          Ao marcar o aceite no cadastro, a loja declara que leu e concorda com tudo abaixo.
        </P>

        <SectionTitle>1. O que é o PaPum</SectionTitle>
        <P>
          O PaPum é uma plataforma de intermediação: exibe a loja e seu cardápio aos clientes da
          cidade, recebe os pedidos e processa o pagamento online pelo Mercado Pago. O PaPum
          <strong> não produz, não vende e não entrega</strong> os produtos. Quem vende, prepara e entrega é a loja.
        </P>

        <SectionTitle>2. Cadastro e conexão com o Mercado Pago</SectionTitle>
        <ul>
          <Li>A loja deve informar dados verdadeiros e mantê-los atualizados (nome, endereço, telefone, horários, preços).</Li>
          <Li><strong>É obrigatório conectar uma conta Mercado Pago</strong> em Configurações para receber pagamentos online (Pix e cartão). O valor dos pedidos cai direto nessa conta.</Li>
          <Li>As taxas do Mercado Pago seguem as condições da conta da loja e não fazem parte deste termo.</Li>
        </ul>

        <SectionTitle>3. Teste grátis, mensalidade e reajuste</SectionTitle>
        <ul>
          <Li>Os primeiros <strong>15 dias são grátis</strong>.</Li>
          <Li>Depois, o acesso depende do pagamento da <strong>mensalidade vigente</strong>, igual para todas as lojas e exibida no painel (Assinatura).</Li>
          <Li>A mensalidade vale por 30 dias a partir do pagamento e não é renovada automaticamente: a loja recebe avisos antes do vencimento e paga pelo painel.</Li>
          <Li>A mensalidade pode ser <strong>reajustada</strong>, com aviso no app com pelo menos <strong>30 dias de antecedência</strong>. O novo valor vale a partir do pagamento seguinte ao aviso.</Li>
        </ul>

        <SectionTitle>4. Comissão sobre pedidos pagos pelo app</SectionTitle>
        <ul>
          <Li>Sobre os pedidos pagos pelo app incide a comissão informada no painel, separada automaticamente pelo Mercado Pago no momento do pagamento.</Li>
          <Li>Se a loja ligar o pagamento na entrega, em dinheiro ou no cartão, cada um desses pedidos entregue tem comissão de <strong>5%</strong>, sem contar a taxa de entrega, somada à próxima mensalidade e discriminada no painel.</Li>
          <Li>Se o pagamento for estornado ao cliente, a comissão daquele pedido também é devolvida.</Li>
        </ul>

        <SectionTitle>5. Serviços adicionais</SectionTitle>
        <ul>
          <Li><strong>Chatbot no WhatsApp:</strong> mensalidade própria, paga antes do uso, no valor mostrado em Configurações (R$ 50,00 por 30 dias no lançamento). Não há renovação automática. O robô só funciona com a mensalidade do PaPum e a do chatbot em dia; se uma vencer, ele para de responder.</Li>
          <Li>O chatbot usa inteligência artificial e pode errar. A loja deve manter cardápio, preços e horário corretos, acompanhar as conversas e atender quando o robô chamar uma pessoa. Há um limite mensal de respostas, informado em Configurações.</Li>
          <Li>As mensagens cobradas pela Meta (WhatsApp) são pagas pela loja diretamente à Meta. A conexão depende das regras e da disponibilidade da Meta.</Li>
          <Li><strong>Ajuda para montar o cardápio:</strong> gratuita. A loja continua responsável por conferir preços, descrições e fotos cadastrados.</Li>
        </ul>

        <SectionTitle>6. Taxas</SectionTitle>
        <ul>
          <Li>Pedidos não aceitos a tempo, que precisem ser cancelados e estornados ao cliente, podem gerar uma <strong>taxa</strong> para a loja, informada no painel.</Li>
          <Li>Taxas pendentes entram na próxima mensalidade. Créditos de cupons são descontados dela.</Li>
        </ul>

        <SectionTitle>7. Cupons e promoções</SectionTitle>
        <ul>
          <Li><strong>Cupom pedido pela loja:</strong> só para lojas com a mensalidade paga e em dia, no máximo 1 pedido a cada 30 dias. O desconto é <strong>dividido 50/50</strong> entre o PaPum e a loja.</Li>
          <Li><strong>Cupom oferecido pelo PaPum:</strong> a loja pode aceitar ou recusar. A divisão do desconto é informada na oferta.</Li>
          <Li><strong>Tetos da parte do PaPum:</strong> até <strong>R$ 5,00 por cupom</strong> e até <strong>R$ 15,00 por loja por mês</strong>. O que passar dos tetos é custo da loja. O cliente sempre recebe o desconto anunciado.</Li>
          <Li>A parte do PaPum é devolvida como <strong>crédito na mensalidade</strong> quando o pedido é entregue. Pedidos cancelados não geram crédito.</Li>
          <Li>Promoções criadas pela loja (preço promocional, combos, frete grátis) são de responsabilidade dela e devem ser cumpridas como anunciadas.</Li>
        </ul>

        <SectionTitle>8. Atraso e suspensão</SectionTitle>
        <ul>
          <Li>A loja recebe avisos antes e no dia do vencimento.</Li>
          <Li>Com a mensalidade vencida, a loja pode ser <strong>suspensa</strong> (deixa de aparecer e de receber pedidos) até o pagamento. Ao pagar, o acesso volta automaticamente.</Li>
          <Li>O PaPum também pode suspender ou ocultar a loja, a qualquer tempo, em caso de descumprimento deste termo, reclamações graves ou risco aos clientes.</Li>
        </ul>

        <SectionTitle>9. Cancelamento</SectionTitle>
        <ul>
          <Li>A loja pode encerrar a parceria a qualquer momento pelos canais de suporte, <strong>sem multa ou fidelidade</strong>.</Li>
          <Li>Valores já pagos não são devolvidos de forma proporcional. Pedidos em andamento devem ser concluídos ou estornados.</Li>
          <Li>O PaPum pode encerrar a parceria com aviso de 30 dias, ou imediatamente nos casos do item 8.</Li>
        </ul>

        <SectionTitle>10. Responsabilidades da loja</SectionTitle>
        <P>A loja é a única responsável:</P>
        <ul>
          <Li>pela <strong>qualidade, segurança, higiene, validade e procedência</strong> dos produtos, e por prepará-los e entregá-los conforme o pedido e o prazo informado;</Li>
          <Li>por manter em dia <strong>todas as licenças</strong> exigidas para a sua atividade, como <strong>alvará de funcionamento, licença da vigilância sanitária</strong>, registros e autorizações dos órgãos competentes;</Li>
          <Li>pela venda de produtos que exigem <strong>licença, registro, receita ou autorização médica ou veterinária</strong> (como medicamentos), cumprindo as regras desses produtos e só vendendo quando estiver autorizada;</Li>
          <Li>por <strong>não vender bebidas alcoólicas, cigarros e outros produtos proibidos a menores de 18 anos</strong>, conferindo a idade do cliente na entrega (documento com foto) e recusando a entrega quando não for possível confirmá-la;</Li>
          <Li>pelos preços, descrições, fotos e informações do cardápio, incluindo alergênicos, e por ter direito de uso das fotos publicadas;</Li>
          <Li>pela emissão de nota fiscal e pelos tributos das suas vendas;</Li>
          <Li>pelo atendimento ao cliente sobre o pedido, trocas, reclamações e estornos, de acordo com o Código de Defesa do Consumidor;</Li>
          <Li>por eventuais danos causados aos clientes ou a terceiros pelos produtos ou pela entrega, inclusive se o PaPum for chamado a responder por eles.</Li>
        </ul>

        <SectionTitle>11. Responsabilidades do PaPum</SectionTitle>
        <ul>
          <Li>Manter o app funcionando com o melhor esforço, exibir a loja aos clientes da cidade e repassar os pedidos.</Li>
          <Li>Dar suporte à loja pelos canais oficiais.</Li>
          <Li>O PaPum não garante volume de vendas e não responde por falhas de internet, do Mercado Pago ou de terceiros.</Li>
        </ul>

        <SectionTitle>12. Dados pessoais</SectionTitle>
        <P>
          A loja recebe dados dos clientes (nome, endereço, contato) <strong>somente para preparar e
          entregar o pedido</strong>. É proibido usá-los para outros fins, vendê-los ou compartilhá-los,
          conforme a Lei Geral de Proteção de Dados (LGPD). Veja também a <a href="/privacidade" className="text-[#d90b12] font-semibold underline">Política de Privacidade</a>.
        </P>

        <SectionTitle>13. Alterações e foro</SectionTitle>
        <ul>
          <Li>Este termo pode ser atualizado. Mudanças importantes são avisadas no app com 30 dias de antecedência; continuar usando a plataforma depois disso significa concordar com a nova versão.</Li>
          <Li>Fica eleito o foro da comarca de <strong>Floresta – PE</strong> para resolver qualquer questão sobre este termo.</Li>
        </ul>

        <P>Dúvidas: WhatsApp <strong>(87) 99971-0850</strong>.</P>
      </>
    ),
  },
};
