import { createFacebookFeedEndpoint } from '../../shared/facebook-feed-endpoint';
import { FACEBOOK_PAGE_ID } from '../../shared/facebook-feed';

export const onRequestGet = createFacebookFeedEndpoint({
  tokenEnv: 'FB_PAGE_TOKEN',
  pageIdEnv: 'FB_PAGE_ID',
  defaultPageId: FACEBOOK_PAGE_ID,
  cacheUrl: 'https://la-conquete-eec.internal/api/facebook-feed',
  notConfiguredMessage:
    'Flux Facebook non configuré : ajoutez le jeton de Page dans les variables FB_PAGE_TOKEN du projet Cloudflare Pages.',
});
