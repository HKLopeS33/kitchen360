# Chatbot no WhatsApp: como ligar

Siga na ordem. Chaves e tokens você digita direto no Supabase. Nunca mande em conversa.
Os nomes dos menus da Meta mudam de vez em quando; procure o mais parecido.

## Parte 1. Supabase do PaPum

1. SQL Editor: rode `supabase-entregador-por-loja.sql` (se ainda não rodou).
2. SQL Editor: rode `supabase-chatbot-whatsapp.sql`.
3. Edge Functions: publique de novo `create-subscription-payment` e `payment-webhook`.
4. Edge Functions: crie `whatsapp-connect` e `whatsapp-webhook` com os arquivos da pasta
   `supabase/functions`. Nas duas, deixe **Verify JWT desligado**.

## Parte 2. Inteligência artificial

1. Crie uma conta em https://platform.claude.com e coloque crédito.
2. Crie uma chave de API e cadastre no Supabase (Edge Functions > Secrets) como `ANTHROPIC_API_KEY`.
   - Opcional, para o robô entender áudio: cadastre a chave da OpenAI como `OPENAI_API_KEY`. Sem ela, ele pede para o cliente escrever.
3. Defina um limite de gasto mensal na conta.

## Parte 3. Aplicativo na Meta

1. Em https://developers.facebook.com, crie um aplicativo do tipo Empresa e ligue ao
   portfólio empresarial do seu CNPJ.
2. Adicione o produto **WhatsApp**.
3. Em Configurações > Básico, copie o ID e a chave secreta do aplicativo.
4. Cadastre os segredos no Supabase:

| Segredo | Valor |
|---|---|
| `META_APP_ID` | ID do aplicativo |
| `META_APP_SECRET` | Chave secreta do aplicativo |
| `META_VERIFY_TOKEN` | Uma senha inventada por você |
| `META_TEST_TOKEN` | Token do número de teste (Parte 4) |
| `META_CONFIG_ID` | Configuração de login (Parte 5) |

5. Em WhatsApp > Configuração > Webhook:
   - URL: `https://lafrpypxfioqvtvilqbp.supabase.co/functions/v1/clever-worker` (a função aparece como "whatsapp-webhook" no painel, mas o endereço é este)
   - Token de verificação: o mesmo `META_VERIFY_TOKEN`
   - Assine os campos: `messages`, `smb_message_echoes`, `account_update`, `history`, `smb_app_state_sync`

## Parte 4. Primeiro teste (antes da aprovação da Meta)

1. Na Meta, em WhatsApp > Configuração da API, pegue o número de teste, o **ID do número** e o
   **ID da conta do WhatsApp**. Adicione o seu celular como destinatário de teste.
2. Cadastre o token em `META_TEST_TOKEN`. O token temporário dura cerca de um dia.
3. No PaPum: Admin > Solicitações > Chatbot > "Cortesia e número de teste". Escolha uma loja sua,
   libere alguns dias e conecte o número de teste. A mensalidade do PaPum dessa loja precisa estar paga.
4. Mande mensagem do seu celular para o número de teste e acompanhe em `/conversas`.

## Parte 5. Liberar para as lojas

1. Faça a verificação da empresa (CNPJ) no Gerenciador de Negócios.
2. Cadastre-se como provedor de tecnologia (Tech Provider).
3. Em Login do Facebook para Empresas > Configurações: ligue o login no cliente, na web, com
   JavaScript e o HTTPS obrigatório. Coloque `https://papumdelivery.com.br/` nos domínios permitidos
   e nos endereços de redirecionamento.
4. Crie uma configuração do tipo **Cadastro Incorporado do WhatsApp**. Se houver escolha, use token
   sem vencimento. O ID dela vai em `META_CONFIG_ID`.
5. Peça na análise do aplicativo o acesso avançado a `whatsapp_business_messaging` e
   `whatsapp_business_management`. A Meta pede vídeos mostrando a conexão e o envio de mensagem.
6. Depois de aprovado, libere alguns dias para 2 ou 3 lojas e teste com elas.
7. Deu certo? Em Admin > Solicitações > Chatbot, toque em **Abrir vendas**. Até lá as lojas veem
   "Em breve" e ninguém consegue pagar.

Antes da aprovação, só administradores e testadores do aplicativo conseguem usar o botão "Conectar WhatsApp".

## O que avisar às lojas

- Cada loja cadastra um cartão na Meta. A Meta cobra as mensagens que passarem da cota grátis.
- Dá para manter o WhatsApp Business no celular, mas ele precisa ser aberto com frequência: depois de
  uns 14 dias parado, a conexão cai.
- Quando a loja responde pelo celular ou pelo painel, o robô fica quieto por 2 horas naquela conversa.
- O robô não atende grupos.
