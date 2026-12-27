import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Chatbot',
  intent:
    'The assistant a tenant’s hotsite offers: a launcher button that opens a chat panel (or a panel set inline in the page), with the conversation, the message field and, when a conversation is interrupted, a way to reach the business directly.',
  usage: [
    'It shows only when the tenant has the assistant switched on and the status check answers “available”; until then, and when it is unavailable, nothing renders, so a visitor never meets a chat button that fails when opened.',
    'Pick the variant by the page: `bubble` is a launcher fixed to the bottom-right corner that opens the panel; `inline` is the panel set in a section of the page with its own heading.',
    'The panel (`ChatbotPanel`) is presentational: the widget owns the conversation and passes the messages, the sending flag and the interrupted flag down.',
    'A reply may contain web links; they become real links that open in a new tab. Nothing else in a reply is interpreted as markup.',
    'When a conversation is interrupted (cap reached or provider down) the field is disabled and the panel offers the business’s WhatsApp (preferred) or phone; with neither, it shows the notice alone.',
    'The panel and launcher never read a dashboard token: the header, the user’s bubbles and the send button use the accent (primary or secondary colour) and every other part the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the assistant’s name, the welcome message, the variant, the accent (primary or secondary), and through the branding the colours and radius.',
  ],
  variants: [
    'variant: bubble (launcher and panel)',
    'variant: inline',
    'accent: primary',
    'accent: secondary',
  ],
  states: [
    'closed launcher',
    'idle (welcome message)',
    'conversation with a linked reply',
    'sending (field and send button disabled)',
    'interrupted with a WhatsApp action',
    'interrupted with a phone action',
    'message too long (validation message)',
    'default branding',
    'custom branding (gallery only)',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/ChatbotWidget.tsx',
    'apps/web/shells/hotsite/components/ChatbotPanel.tsx',
    'apps/web/shells/hotsite/components/chatbot-icons.tsx',
    'apps/web/shells/hotsite/components/linkify-chat-text.tsx',
  ],
  htmlEquivalent: 'chatbot',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'The closed launcher exists only after the status check answers, which a static render cannot wait for: that story is gallery-only and the check is answered from a stub (no network).',
  ],
};
