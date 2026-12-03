/** Endereço oficial do site: use em todo link que vai ser compartilhado. */
export const SITE_URL = 'https://papumdelivery.com.br';

/** Link público da loja, sempre no domínio oficial (mesmo aberto pelo endereço antigo ou pelo app). */
export const storeUrl = (restaurantId: string) => `${SITE_URL}/restaurantes/${restaurantId}`;
