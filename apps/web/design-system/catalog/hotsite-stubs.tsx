import { useEffect, useState } from 'react';
import type { SessionResponse } from '@ikaro/types';
import { bffClient } from '@/shared/lib/api/bff-client';

// What a hotsite story needs to be deterministic without a network or a clock (TD78 Story 10). A
// story runs in the browser (Storybook) and in jsdom (the smoke spec and the HTML generator), where
// vitest's fake timers are not available to it, so each helper installs and removes a plain global
// on its own, by the component's lifetime: nothing leaks from one story into the next.

type Release = () => void;

// Installs a global when the story first renders, so a child that reads it in its own render or
// effect already sees it, and puts the original back when the story unmounts.
function Scope({
  install,
  children,
}: {
  readonly install: () => Release;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const [release] = useState(install);
  useEffect(() => release, [release]);
  return <>{children}</>;
}

// The instant every date-bearing hotsite story reads as "now": the same mid-January day the shell
// generator pins (`design-system/shells/render-shells.tsx`), so a footer prints the same year in
// both catalogs.
export const PINNED_NOW_MS = Date.parse('2026-01-15T12:00:00.000Z');

class PinnedDate extends Date {
  constructor(value?: number | string | Date) {
    super(value ?? PINNED_NOW_MS);
  }

  static override now(): number {
    return PINNED_NOW_MS;
  }
}

// `new Date()` and `Date.now()` answer the pinned instant; a date built from a value is untouched.
// Only `Date` is replaced, so no timer the page waits on changes. Stories rendered together share
// one replacement and the last one out puts the real `Date` back.
let pinnedUsers = 0;
let realDate: DateConstructor | undefined;

// `Object.defineProperty` rather than an assignment: a subclass is not assignable to
// `DateConstructor` (its call signature returns a string), and a cast would hide that.
function setGlobalDate(value: DateConstructor | typeof PinnedDate): void {
  Object.defineProperty(globalThis, 'Date', { value, configurable: true, writable: true });
}

function pinClock(): Release {
  if (pinnedUsers === 0) {
    realDate = globalThis.Date;
    setGlobalDate(PinnedDate);
  }
  pinnedUsers += 1;
  return () => {
    pinnedUsers -= 1;
    if (pinnedUsers === 0 && realDate !== undefined) {
      setGlobalDate(realDate);
      realDate = undefined;
    }
  };
}

export function PinnedClock({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return <Scope install={pinClock}>{children}</Scope>;
}

// A session answer, or `pending` for the loading state: the request that never settles.
export type SessionAnswer = SessionResponse | 'pending';

// The slugs the auth bar stories ask `/api/session` for. The stub answers per slug, so several bars
// of different states can sit on one page, each reading its own answer.
export const SESSION_SLUGS = {
  loading: 'lava-rapido',
  signedOut: 'lava-rapido-visitante',
  customer: 'lava-rapido-cliente',
  staff: 'lava-rapido-equipe',
} as const;

export const SESSION_ANSWERS: Readonly<Record<string, SessionAnswer>> = {
  [SESSION_SLUGS.loading]: 'pending',
  [SESSION_SLUGS.signedOut]: { staff: null, customer: null },
  [SESSION_SLUGS.customer]: { staff: null, customer: { customerId: 'c-1', name: 'Ana Souza' } },
  [SESSION_SLUGS.staff]: { staff: { id: 's-1', name: 'Marina' }, customer: null },
};

function requestUrl(input: Parameters<typeof fetch>[0]): URL {
  const raw = input instanceof Request ? input.url : input.toString();
  return new URL(raw, 'https://catalog.invalid');
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

// `/api/session?slug=` answers from `SESSION_ANSWERS` by slug, `/api/customers/tenants` answers none (a single tenant)
// , and every other request never settles: nothing reaches a network.
function stubSessionFetch(): Release {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input) => {
    const url = requestUrl(input);
    if (url.pathname === '/api/session') {
      const answer = SESSION_ANSWERS[url.searchParams.get('slug') ?? ''];
      return answer === undefined || answer === 'pending'
        ? new Promise<Response>(() => undefined)
        : Promise.resolve(jsonResponse(answer));
    }
    if (url.pathname === '/api/customers/tenants') {
      return Promise.resolve(jsonResponse([]));
    }
    return new Promise<Response>(() => undefined);
  };
  return () => {
    globalThis.fetch = realFetch;
  };
}

export function StubbedSession({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return <Scope install={stubSessionFetch}>{children}</Scope>;
}

// The chatbot's pre-flight (`GET /public/platform/chatbot/status`) answers "available" and no other
// request is answered: the widget never sends a message from a story.
function stubChatbotAvailable(): Release {
  const realAdapter = bffClient.defaults.adapter;
  bffClient.defaults.adapter = (config) =>
    Promise.resolve({
      data: { available: true },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    });
  return () => {
    bffClient.defaults.adapter = realAdapter;
  };
}

export function StubbedChatbotStatus({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return <Scope install={stubChatbotAvailable}>{children}</Scope>;
}
